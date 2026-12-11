
import { useEffect, useState } from "react";
import "./RiderDashboard.css";

const BASE_URL = "http://localhost:8000";

function getCsrfToken() {
  const cookie = document.cookie
    .split("; ")
    .find((item) => item.startsWith("csrftoken="));

  return cookie ? decodeURIComponent(cookie.split("=")[1]) : "";
}

async function readResponse(response) {
  const text = await response.text();

  try {
    return text ? JSON.parse(text) : {};
  } catch {
    return {};
  }
}

function getList(payload) {
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload.results)) return payload.results;
  return [];
}

function getErrorMessage(payload, fallback) {
  if (typeof payload === "string") return payload;
  if (payload.detail) return payload.detail;

  return Object.entries(payload)
    .map(([key, value]) => {
      const message = Array.isArray(value) ? value.join(", ") : value;
      return `${key}: ${message}`;
    })
    .join(" | ") || fallback;
}

function formatMoney(value) {
  return `KSh ${Number(value || 0).toLocaleString("en-KE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function displayStatus(value) {
  if (!value) return "Not provided";
  return value.replaceAll("_", " ");
}

function RiderDashboard({ onLogout }) {
  const [user, setUser] = useState(null);
  const [assignments, setAssignments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busyId, setBusyId] = useState(null);
  const [loggingOut, setLoggingOut] = useState(false);

  const [paymentForms, setPaymentForms] = useState({});
  const [paymentBusyId, setPaymentBusyId] = useState(null);

  useEffect(() => {
    loadDashboard();
  }, []);

  async function loadDashboard() {
    try {
      setRefreshing(true);
      setError("");

      const userResponse = await fetch(`${BASE_URL}/api/auth/me/`, {
        credentials: "include",
      });

      const currentUser = await readResponse(userResponse);

      if (!userResponse.ok) {
        throw new Error(
          getErrorMessage(currentUser, "Unable to load your account.")
        );
      }

      if (currentUser.role !== "RIDER") {
        throw new Error("This page is only available to riders.");
      }

      const assignmentResponse = await fetch(
        `${BASE_URL}/api/fulfillment/rider-assignments/`,
        { credentials: "include" }
      );

      const assignmentData = await readResponse(assignmentResponse);

      if (!assignmentResponse.ok) {
        throw new Error(
          getErrorMessage(
            assignmentData,
            "Unable to load your delivery assignments."
          )
        );
      }

      setUser(currentUser);
      setAssignments(getList(assignmentData));
    } catch (err) {
      setError(err.message || "Unable to load the rider dashboard.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }

  async function postRequest(endpoint, body = {}) {
    const csrfResponse = await fetch(`${BASE_URL}/api/csrf/`, {
      credentials: "include",
    });

    if (!csrfResponse.ok) {
      throw new Error("Unable to prepare the request. Please refresh.");
    }

    const csrfToken = getCsrfToken();

    if (!csrfToken) {
      throw new Error("CSRF token not found. Please refresh the page.");
    }

    const response = await fetch(`${BASE_URL}${endpoint}`, {
      method: "POST",
      credentials: "include",
      headers: {
        "Content-Type": "application/json",
        "X-CSRFToken": csrfToken,
      },
      body: JSON.stringify(body),
    });

    const payload = await readResponse(response);

    if (!response.ok) {
      throw new Error(
        getErrorMessage(payload, "The request could not be completed.")
      );
    }

    return payload;
  }

  async function handleAssignmentAction(assignmentId, action) {
    try {
      setBusyId(assignmentId);
      setError("");
      setMessage("");

      await postRequest(
        `/api/fulfillment/rider-assignments/${assignmentId}/${action}/`
      );

      setMessage(
        action === "accept"
          ? "Delivery accepted successfully."
          : action === "start"
            ? "Delivery started successfully."
            : "Delivery completed successfully."
      );

      await loadDashboard();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId(null);
    }
  }

  function updatePaymentForm(assignmentId, field, value) {
    setPaymentForms((previous) => ({
      ...previous,
      [assignmentId]: {
        ...previous[assignmentId],
        [field]: value,
      },
    }));
  }

  async function handleRecordPayment(assignment) {
    const form = paymentForms[assignment.id] || {};
    const orderId =
      typeof assignment.order === "object"
        ? assignment.order.id
        : assignment.order;

    if (!orderId) {
      setError("The order ID is missing from this assignment.");
      return;
    }

    if (!form.amount || Number(form.amount) <= 0) {
      setError("Enter a valid payment amount.");
      return;
    }

    if (
      form.payment_method === "MPESA" &&
      !form.transaction_reference?.trim()
    ) {
      setError("Enter the M-Pesa transaction reference.");
      return;
    }

    try {
      setPaymentBusyId(assignment.id);
      setError("");
      setMessage("");

      await postRequest("/api/fulfillment/payments/", {
        order: orderId,
        amount: form.amount,
        payment_method: form.payment_method || "CASH",
        transaction_reference: form.transaction_reference || "",
        notes: form.notes || "",
      });

      setMessage(
        "Payment recorded successfully. It is awaiting management confirmation."
      );

      setPaymentForms((previous) => ({
        ...previous,
        [assignment.id]: {
          amount: "",
          payment_method: "CASH",
          transaction_reference: "",
          notes: "",
        },
      }));
    } catch (err) {
      setError(err.message);
    } finally {
      setPaymentBusyId(null);
    }
  }

  async function handleLogout() {
    if (onLogout) {
      onLogout();
      return;
    }

    try {
      setLoggingOut(true);
      await postRequest("/api/auth/logout/");
      window.location.reload();
    } catch (err) {
      setError(err.message);
      setLoggingOut(false);
    }
  }

  const activeAssignments = assignments.filter(
    (item) => !["DELIVERED", "FAILED", "CANCELLED"].includes(item.status)
  );

  const completedAssignments = assignments.filter(
    (item) => item.status === "DELIVERED"
  );

  const failedAssignments = assignments.filter(
    (item) => ["FAILED", "CANCELLED"].includes(item.status)
  );

  function assignmentOrder(assignment) {
    return typeof assignment.order === "object"
      ? assignment.order
      : {};
  }

  function getOrderId(assignment) {
    return typeof assignment.order === "object"
      ? assignment.order.id
      : assignment.order;
  }

  function getAssignmentValue(assignment, field) {
    const order = assignmentOrder(assignment);
    return assignment[field] ?? order[field] ?? "";
  }

  function renderProgress(status) {
    const steps = [
      { key: "ASSIGNED", label: "Assigned" },
      { key: "ACCEPTED", label: "Accepted" },
      { key: "PICKED_UP", label: "Picked up" },
      { key: "IN_TRANSIT", label: "In transit" },
      { key: "DELIVERED", label: "Delivered" },
    ];

    const currentIndex = steps.findIndex((step) => step.key === status);

    return (
      <div className="rider-progress">
        {steps.map((step, index) => (
          <div
            className={`rider-progress-step ${
              currentIndex >= index ? "completed" : ""
            }`}
            key={step.key}
          >
            <span className="rider-progress-dot">
              {currentIndex > index ? "✓" : index + 1}
            </span>
            <span className="rider-progress-label">{step.label}</span>
          </div>
        ))}
      </div>
    );
  }

  if (loading) {
    return (
      <div className="rider-loading">
        <div className="rider-loader"></div>
        <p>Preparing your delivery workspace...</p>
      </div>
    );
  }

  return (
    <div className="rider-dashboard">
      <header className="rider-header">
        <div className="rider-brand">
        
          <div>
            <h1>ShelfSpace</h1>
            <p>RIDER DELIVERY PORTAL</p>
          </div>
        </div>

        <div className="rider-account">
          <div className="rider-account-info">
           
            <div>
              <strong>
                {user?.first_name || user?.username || "Rider"}
              </strong>
              <small>Delivery Partner</small>
            </div>
          </div>

          <button
            type="button"
            onClick={handleLogout}
            disabled={loggingOut}
            className="rider-logout-button"
          >
            {loggingOut ? "Logging out..." : "Log Out"}
          </button>
        </div>
      </header>

      <main className="rider-main">
        <section className="rider-welcome">
          <div>
            <span className="rider-eyebrow">RIDER WORKSPACE</span>
            <h2>
              Welcome back, {user?.first_name || user?.username || "Rider"}!
            </h2>
            <p>Here is an overview of your delivery activities.</p>
          </div>

          <button
            type="button"
            className="rider-refresh-button"
            onClick={loadDashboard}
            disabled={refreshing}
          >
            {refreshing ? "Refreshing..." : "↻ Refresh"}
          </button>
        </section>

        {error && (
          <div className="rider-alert rider-error">
            <strong>Something needs attention</strong>
            <p>{error}</p>
          </div>
        )}

        {message && (
          <div className="rider-alert rider-success">
            <strong>Success</strong>
            <p>{message}</p>
          </div>
        )}

        <section className="rider-stats">
          <article className="rider-stat-card">
            <div className="rider-stat-icon">▤</div>
            <span>Total Assignments</span>
            <strong>{assignments.length}</strong>
            <small>All assigned deliveries</small>
          </article>

          <article className="rider-stat-card">
            <div className="rider-stat-icon">↗</div>
            <span>Active Deliveries</span>
            <strong>{activeAssignments.length}</strong>
            <small>Awaiting completion</small>
          </article>

          <article className="rider-stat-card">
            <div className="rider-stat-icon">✓</div>
            <span>Completed Deliveries</span>
            <strong>{completedAssignments.length}</strong>
            <small>Successfully delivered</small>
          </article>

          <article className="rider-stat-card">
            <div className="rider-stat-icon">!</div>
            <span>Failed / Cancelled</span>
            <strong>{failedAssignments.length}</strong>
            <small>Assignments needing attention</small>
          </article>
        </section>

        <section className="rider-section">
          <div className="rider-section-heading">
            <div>
              <span className="rider-eyebrow">DELIVERY MANAGEMENT</span>
              <h2>My Deliveries</h2>
              <p>View your assignments and update their progress.</p>
            </div>
            <span className="rider-count">
              {assignments.length} assignments
            </span>
          </div>

          {assignments.length === 0 ? (
            <div className="rider-empty">
              <div className="rider-empty-icon">▤</div>
              <h3>No deliveries assigned yet</h3>
              <p>
                New assignments from ShelfSpace management will appear here.
              </p>
            </div>
          ) : (
            <div className="rider-delivery-list">
              {assignments.map((assignment) => {
                const status = assignment.status;
                const order = assignmentOrder(assignment);
                const isBusy = busyId === assignment.id;
                const paymentBusy = paymentBusyId === assignment.id;

                const isActive = ![
                  "DELIVERED",
                  "FAILED",
                  "CANCELLED",
                ].includes(status);

                const paymentForm = paymentForms[assignment.id] || {
                  amount: "",
                  payment_method: "CASH",
                  transaction_reference: "",
                  notes: "",
                };

                const customerName =
                  getAssignmentValue(assignment, "customer_name") ||
                  "Customer details unavailable";

                const paymentReference = getOrderId(assignment);

                return (
                  <article
                    className="rider-delivery-card"
                    key={assignment.id}
                  >
                    <div className="rider-delivery-top">
                      <div>
                        <span className="rider-eyebrow">ORDER REFERENCE</span>
                        <h3>
                          {getAssignmentValue(assignment, "order_reference") ||
                            `Order #${paymentReference}`}
                        </h3>
                        <p className="rider-customer-name">
                          {customerName}
                        </p>
                      </div>

                      <span
                        className={`rider-status ${status?.toLowerCase()}`}
                      >
                        {displayStatus(status)}
                      </span>
                    </div>

                    <div className="rider-delivery-details">
                      <div className="rider-detail-item">
                        <span>Customer phone</span>
                        <strong>
                          {getAssignmentValue(assignment, "customer_phone") ||
                            "Not provided"}
                        </strong>
                      </div>

                      <div className="rider-detail-item">
                        <span>Delivery address</span>
                        <strong>
                          {getAssignmentValue(assignment, "delivery_address") ||
                            "Not provided"}
                        </strong>
                      </div>

                      <div className="rider-detail-item">
                        <span>Vendor</span>
                        <strong>
                          {getAssignmentValue(assignment, "vendor_name") ||
                            "Not provided"}
                        </strong>
                      </div>

                      <div className="rider-detail-item">
                        <span>Order status</span>
                        <strong>
                          {displayStatus(order.status)}
                        </strong>
                      </div>
                    </div>

                    <div className="rider-progress-section">
                      <h4>Delivery progress</h4>
                      {renderProgress(status)}
                    </div>

                    {isActive && (
                      <div className="rider-actions">
                        {status === "ASSIGNED" && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() =>
                              handleAssignmentAction(
                                assignment.id,
                                "accept"
                              )
                            }
                          >
                            {isBusy ? "Please wait..." : "Accept Delivery"}
                          </button>
                        )}

                        {status === "ACCEPTED" && (
                          <div className="rider-waiting-note">
                            <strong>Delivery accepted</strong>
                            <span>
                              Waiting for management to hand over the order.
                            </span>
                          </div>
                        )}

                        {status === "PICKED_UP" && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() =>
                              handleAssignmentAction(
                                assignment.id,
                                "start"
                              )
                            }
                          >
                            {isBusy ? "Please wait..." : "Start Delivery"}
                          </button>
                        )}

                        {status === "IN_TRANSIT" && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() =>
                              handleAssignmentAction(
                                assignment.id,
                                "complete"
                              )
                            }
                          >
                            {isBusy ? "Please wait..." : "Complete Delivery"}
                          </button>
                        )}
                      </div>
                    )}

                    {isActive && (
                      <div className="rider-payment">
                        <div className="rider-payment-heading">
                          <div>
                            <span className="rider-eyebrow">
                              PAYMENT COLLECTION
                            </span>
                            <h4>Record Customer Payment</h4>
                          </div>
                          <span className="rider-payment-icon">KSh</span>
                        </div>

                        <p>
                          Record money collected from the customer. Payments
                          remain pending until management confirms them.
                        </p>

                        <div className="rider-payment-fields">
                          <label>
                            Amount received (KSh)
                            <input
                              type="number"
                              min="0.01"
                              step="0.01"
                              value={paymentForm.amount}
                              onChange={(event) =>
                                updatePaymentForm(
                                  assignment.id,
                                  "amount",
                                  event.target.value
                                )
                              }
                              placeholder="Enter amount received"
                            />
                          </label>

                          <label>
                            Payment method
                            <select
                              value={paymentForm.payment_method}
                              onChange={(event) =>
                                updatePaymentForm(
                                  assignment.id,
                                  "payment_method",
                                  event.target.value
                                )
                              }
                            >
                              <option value="CASH">Cash</option>
                              <option value="MPESA">M-Pesa</option>
                              <option value="BANK">Bank Transfer</option>
                            </select>
                          </label>

                          {paymentForm.payment_method === "MPESA" && (
                            <label>
                              M-Pesa transaction code
                              <input
                                type="text"
                                value={paymentForm.transaction_reference}
                                onChange={(event) =>
                                  updatePaymentForm(
                                    assignment.id,
                                    "transaction_reference",
                                    event.target.value
                                  )
                                }
                                placeholder="e.g. QAB123XYZ"
                              />
                            </label>
                          )}

                          <label className="rider-payment-notes">
                            Notes (optional)
                            <input
                              type="text"
                              value={paymentForm.notes}
                              onChange={(event) =>
                                updatePaymentForm(
                                  assignment.id,
                                  "notes",
                                  event.target.value
                                )
                              }
                              placeholder="Additional payment details"
                            />
                          </label>
                        </div>

                        <button
                          type="button"
                          className="rider-payment-button"
                          disabled={paymentBusy}
                          onClick={() => handleRecordPayment(assignment)}
                        >
                          {paymentBusy ? "Recording..." : "Record Payment"}
                        </button>
                      </div>
                    )}

                    {!isActive && (
                      <div className="rider-completed-note">
                        {status === "DELIVERED"
                          ? "✓ This delivery has been completed."
                          : "This assignment is no longer active."}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </section>

        <footer className="rider-footer">
          <strong>ShelfSpace</strong>
          <span>Business Management System</span>
        </footer>
      </main>
    </div>
  );
}

export default RiderDashboard;
