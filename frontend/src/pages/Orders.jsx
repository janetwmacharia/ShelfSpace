
import { useCallback, useEffect, useState } from "react";

const BASE_URL = "http://localhost:8000/api";
const ORDERS_URL = `${BASE_URL}/fulfillment/orders/`;
const PAYMENTS_URL = `${BASE_URL}/fulfillment/payments/`;
const CSRF_URL = `${BASE_URL}/csrf/`;

// Read CSRF cookie
function getCookie(name) {
  const cookies = document.cookie.split(";");

  for (const cookie of cookies) {
    const trimmed = cookie.trim();

    if (trimmed.startsWith(`${name}=`)) {
      return decodeURIComponent(
        trimmed.substring(name.length + 1)
      );
    }
  }

  return null;
}

// Safely read API responses
async function readResponse(response) {
  const text = await response.text();

  if (!text) return {};

  try {
    return JSON.parse(text);
  } catch {
    return { detail: text };
  }
}

// Handle normal and paginated API responses
function getList(payload) {
  if (Array.isArray(payload)) return payload;

  if (Array.isArray(payload?.results)) {
    return payload.results;
  }

  return [];
}

// Format API errors
function getErrorMessage(payload, fallback) {
  if (payload?.detail) return payload.detail;

  if (payload && typeof payload === "object") {
    const messages = Object.entries(payload).map(
      ([field, value]) => {
        return `${field}: ${
          Array.isArray(value)
            ? value.join(" ")
            : String(value)
        }`;
      }
    );

    if (messages.length) return messages.join(" | ");
  }

  return fallback;
}

// Format currency
function money(value) {
  return `KSh ${Number(value || 0).toLocaleString("en-KE", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}`;
}

// Format dates
function dateTime(value) {
  if (!value) return "—";

  const parsed = new Date(value);

  if (Number.isNaN(parsed.getTime())) return "—";

  return parsed.toLocaleString("en-KE", {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

// Convert database choices into readable labels
function readable(value) {
  if (!value) return "—";

  return String(value).replaceAll("_", " ");
}

// Payment status styling
// Payment status styling
function statusClass(value) {
  const status = String(value || "").toUpperCase();

  if (["PAID", "CONFIRMED", "COMPLETED"].includes(status)) {
    return "paid";
  }

  if (status === "PARTIALLY_PAID") {
    return "partially-paid";
  }

  if (status === "UNPAID") {
    return "unpaid";
  }

  if (["REJECTED", "CANCELLED", "FAILED"].includes(status)) {
    return "rejected";
  }

  return "pending";
}

function Orders() {
  const [orders, setOrders] = useState([]);
  const [payments, setPayments] = useState([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const [selectedOrder, setSelectedOrder] = useState(null);

  const [actionLoading, setActionLoading] = useState(false);
  const [paymentActionId, setPaymentActionId] = useState(null);

  // =====================================
  // LOAD ORDERS AND PAYMENTS
  // =====================================

  const loadOrders = useCallback(async (showLoader = true) => {
    try {
      if (showLoader) {
        setLoading(true);
      }

      setError("");

      const [ordersResponse, paymentsResponse] =
        await Promise.all([
          fetch(ORDERS_URL, {
            credentials: "include",
            headers: {
              Accept: "application/json",
            },
          }),

          fetch(PAYMENTS_URL, {
            credentials: "include",
            headers: {
              Accept: "application/json",
            },
          }),
        ]);

      const [ordersPayload, paymentsPayload] =
        await Promise.all([
          readResponse(ordersResponse),
          readResponse(paymentsResponse),
        ]);

      if (!ordersResponse.ok) {
        throw new Error(
          getErrorMessage(
            ordersPayload,
            `Unable to load orders (${ordersResponse.status}).`
          )
        );
      }

      if (!paymentsResponse.ok) {
        throw new Error(
          getErrorMessage(
            paymentsPayload,
            `Unable to load payments (${paymentsResponse.status}).`
          )
        );
      }

      const orderList = getList(ordersPayload);
      const paymentList = getList(paymentsPayload);

      setOrders(orderList);
      setPayments(paymentList);

      // Update the selected order without creating
      // a dependency cycle in loadOrders.
      setSelectedOrder((currentOrder) => {
        if (!currentOrder) return null;

        return (
          orderList.find(
            (order) => order.id === currentOrder.id
          ) || null
        );
      });

    } catch (err) {
      setError(
        err.message || "Unable to load order management data."
      );
    } finally {
      if (showLoader) {
        setLoading(false);
      }
    }
  }, []);

  // Initial loading
  useEffect(() => {
    loadOrders();
  }, [loadOrders]);

  // =====================================
  // CSRF HEADERS
  // =====================================

  async function getCsrfHeaders() {
    const csrfResponse = await fetch(CSRF_URL, {
      credentials: "include",
    });

    if (!csrfResponse.ok) {
      throw new Error(
        "Unable to prepare this action. Refresh and try again."
      );
    }

    const csrfToken = getCookie("csrftoken");

    if (!csrfToken) {
      throw new Error(
        "CSRF token missing. Please refresh and try again."
      );
    }

    return {
      Accept: "application/json",
      "Content-Type": "application/json",
      "X-CSRFToken": csrfToken,
    };
  }

  // =====================================
  // ORDER MANAGEMENT ACTIONS
  // =====================================

  async function performOrderAction(order, action) {
    const labels = {
      process: "process this order",
      ready: "mark this order as ready",
      handover: "hand over this order",
    };

    if (
      !window.confirm(
        `Are you sure you want to ${labels[action]}?`
      )
    ) {
      return;
    }

    try {
      setActionLoading(true);
      setError("");
      setMessage("");

      const headers = await getCsrfHeaders();

      const response = await fetch(
        `${ORDERS_URL}${order.id}/${action}/`,
        {
          method: "POST",
          credentials: "include",
          headers,
          body: JSON.stringify({}),
        }
      );

      const payload = await readResponse(response);

      if (!response.ok) {
        throw new Error(
          getErrorMessage(
            payload,
            "Unable to update this order."
          )
        );
      }

      setMessage(
        `Order ${
          payload.order_reference || order.order_reference
        } updated successfully.`
      );

      await loadOrders(false);

    } catch (err) {
      setError(err.message);
    } finally {
      setActionLoading(false);
    }
  }

  // =====================================
  // PAYMENT CONFIRMATION AND REJECTION
  // =====================================

  async function performPaymentAction(payment, action) {
    const isConfirm = action === "confirm";

    let reason = "";

    if (isConfirm) {
      const confirmed = window.confirm(
        `Confirm receipt of ${money(payment.amount)} for ${
          payment.order_reference ||
          `order #${payment.order}`
        }?`
      );

      if (!confirmed) return;

    } else {
      reason =
        window.prompt(
          "Enter the reason for rejecting this payment report:",
          "Unable to verify payment details"
        ) || "";

      if (!reason.trim()) return;
    }

    try {
      setPaymentActionId(payment.id);
      setError("");
      setMessage("");

      const headers = await getCsrfHeaders();

      const response = await fetch(
        `${PAYMENTS_URL}${payment.id}/${action}/`,
        {
          method: "POST",
          credentials: "include",
          headers,
          body: JSON.stringify(
            isConfirm
              ? {}
              : { reason: reason.trim() }
          ),
        }
      );

      const payload = await readResponse(response);

      if (!response.ok) {
        throw new Error(
          getErrorMessage(
            payload,
            `Unable to ${action} this payment.`
          )
        );
      }

      setMessage(
        isConfirm
          ? `Payment #${payment.id} confirmed successfully.`
          : `Payment #${payment.id} rejected.`
      );

      await loadOrders(false);

    } catch (err) {
      setError(
        err.message || `Unable to ${action} payment.`
      );
    } finally {
      setPaymentActionId(null);
    }
  }

  // =====================================
  // DASHBOARD STATISTICS
  // =====================================

  const completedOrders = orders.filter(
    (order) => order.status === "COMPLETED"
  ).length;

  const pendingOrders = orders.filter(
    (order) =>
      !["COMPLETED", "CANCELLED"].includes(order.status)
  ).length;

  const pendingPayments = payments.filter(
    (payment) => payment.status === "PENDING"
  );

  const confirmedPaymentsTotal = payments
    .filter(
      (payment) => payment.status === "CONFIRMED"
    )
    .reduce(
      (total, payment) =>
        total + Number(payment.amount || 0),
      0
    );

  // =====================================
  // ORDER ACTION BUTTONS
  // =====================================

  function renderOrderActions(order) {
    if (order.fulfillment_method !== "LOCAL_DELIVERY") {
      return (
        <p className="muted-text">
          Use the{" "}
          {readable(order.fulfillment_method).toLowerCase()}
          {" "}workflow for this order.
        </p>
      );
    }

    if (order.status === "SUBMITTED") {
      return (
        <button
          className="primary-button"
          disabled={actionLoading}
          onClick={() =>
            performOrderAction(order, "process")
          }
        >
          Process Order
        </button>
      );
    }

    if (order.status === "PROCESSING") {
      return (
        <button
          className="primary-button"
          disabled={actionLoading}
          onClick={() =>
            performOrderAction(order, "ready")
          }
        >
          Mark as Ready
        </button>
      );
    }

    if (order.status === "READY") {
      return (
        <button
          className="primary-button"
          disabled={actionLoading}
          onClick={() =>
            performOrderAction(order, "handover")
          }
        >
          Hand Over to Rider
        </button>
      );
    }

    return (
      <p className="muted-text">
        No management action available for this status.
      </p>
    );
  }

  // =====================================
  // MAIN PAGE
  // =====================================

  return (
    <div>

      {/* PAGE HEADER */}

      <div className="page-intro">
        <div>
          <h2>Order &amp; Payment Management</h2>

          <p>
            Monitor vendor orders, verify customer payments
            and manage fulfilment progress.
          </p>
        </div>

        <button
          className="primary-button"
          onClick={() => loadOrders()}
          disabled={loading}
        >
          ↻ Refresh Data
        </button>
      </div>

      {message && (
        <p role="status" style={{ color: "green" }}>
          {message}
        </p>
      )}

      {error && (
        <p role="alert" style={{ color: "red" }}>
          {error}
        </p>
      )}

      {loading && (
        <p>Loading orders and payments...</p>
      )}

      {!loading && (
        <>

          {/* STATISTICS */}

          <div className="stats-grid">

            <div className="stat-card">
              <div className="stat-top">
                <span>Total Orders</span>
                <div className="stat-icon">▤</div>
              </div>

              <h3>{orders.length}</h3>
              <p>All registered orders</p>
            </div>

            <div className="stat-card">
              <div className="stat-top">
                <span>Pending Orders</span>
                <div className="stat-icon">◷</div>
              </div>

              <h3>{pendingOrders}</h3>
              <p>Still being processed</p>
            </div>

            <div className="stat-card">
              <div className="stat-top">
                <span>Completed Orders</span>
                <div className="stat-icon">✓</div>
              </div>

              <h3>{completedOrders}</h3>
              <p>Successfully completed</p>
            </div>

            <div className="stat-card">
              <div className="stat-top">
                <span>Payments Awaiting Review</span>
                <div className="stat-icon">KSh</div>
              </div>

              <h3>{pendingPayments.length}</h3>
              <p>Vendor and staff payment reports</p>
            </div>

          </div>

          {/* PAYMENT VERIFICATION */}

          <section className="panel">

            <div className="panel-heading">
              <div>
                <h3>Payment Verification</h3>

                <p>
                  Review reported payments before they
                  count as money received.
                </p>
              </div>

              <strong>
                {money(confirmedPaymentsTotal)} confirmed
              </strong>
            </div>

            <div className="table-wrapper">

              <table>
                <thead>
                  <tr>
                    <th>ORDER REF.</th>
                    <th>VENDOR</th>
                    <th>AMOUNT</th>
                    <th>METHOD</th>
                    <th>TRANSACTION REF.</th>
                    <th>REPORTED BY</th>
                    <th>DATE</th>
                    <th>STATUS / ACTION</th>
                  </tr>
                </thead>

                <tbody>
                  {payments.length > 0 ? (
                    payments.map((payment) => (
                      <tr key={payment.id}>

                        <td className="order-ref">
                          {payment.order_reference ||
                            `Order #${payment.order}`}
                        </td>

                        <td>
                          {payment.vendor_name ||
                            payment.vendor_business_name ||
                            "—"}
                        </td>

                        <td>{money(payment.amount)}</td>

                        <td>
                          {readable(payment.payment_method)}
                        </td>

                        <td>
                          {payment.transaction_reference || "—"}
                        </td>

                        <td>
                          {payment.recorded_by_username || "—"}
                        </td>

                        <td>
                          {dateTime(payment.recorded_at)}
                        </td>

                        <td>

                          <span
                            className={`status ${statusClass(
                              payment.status
                            )}`}
                          >
                            {readable(payment.status)}
                          </span>

                          {payment.status === "PENDING" && (
                            <div
                              style={{
                                display: "flex",
                                gap: "8px",
                                marginTop: "8px",
                                flexWrap: "wrap",
                              }}
                            >

                              <button
                                className="primary-button"
                                disabled={
                                  paymentActionId !== null
                                }
                                onClick={() =>
                                  performPaymentAction(
                                    payment,
                                    "confirm"
                                  )
                                }
                              >
                                {paymentActionId === payment.id
                                  ? "Processing..."
                                  : "Confirm"}
                              </button>

                              <button
                                className="text-button"
                                disabled={
                                  paymentActionId !== null
                                }
                                onClick={() =>
                                  performPaymentAction(
                                    payment,
                                    "reject"
                                  )
                                }
                              >
                                Reject
                              </button>

                            </div>
                          )}

                        </td>

                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan="8">
                        No payment reports have been submitted yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>

            </div>

          </section>

          {/* REGISTERED ORDERS */}

          <section
            className="panel"
            style={{ marginTop: "24px" }}
          >

            <div className="panel-heading">
              <div>
                <h3>Registered Orders</h3>

                <p>
                  Orders received from ShelfSpace vendors.
                </p>
              </div>
            </div>

            <div className="table-wrapper">

              <table>
                <thead>
                  <tr>
                    <th>ORDER REF.</th>
                    <th>VENDOR</th>
                    <th>CUSTOMER</th>
                    <th>PHONE</th>
                    <th>FULFILMENT</th>
                    <th>ORDER TOTAL</th>
                    <th>PAID</th>
                    <th>BALANCE</th>
                    <th>PAYMENT</th>
                    <th>STATUS</th>
                    <th>ACTION</th>
                  </tr>
                </thead>

                <tbody>
                  {orders.length > 0 ? (
                    orders.map((order) => (
                      <tr key={order.id}>

                        <td className="order-ref">
                          {order.order_reference}
                        </td>

                        <td>
                          {order.vendor_name || "—"}
                        </td>

                        <td>{order.customer_name}</td>

                        <td>{order.customer_phone}</td>

                        <td>
                          {readable(order.fulfillment_method)}
                        </td>

                        <td>{money(order.order_total)}</td>

                        <td>{money(order.amount_paid)}</td>

                        <td>{money(order.balance_due)}</td>

                        <td>
                          <span
                            className={`status payment-status ${statusClass(
                              order.payment_status
                            )}`}
                          >
                            {readable(order.payment_status)}
                          </span>
                        </td>

                        <td>
                          <span
                            className={`status ${String(
                              order.status || ""
                            )
                              .toLowerCase()
                              .replaceAll("_", "-")}`}
                          >
                            {readable(order.status)}
                          </span>
                        </td>

                        <td>
                          <button
                            className="text-button"
                            onClick={() => {
                              setSelectedOrder(order);
                              setMessage("");
                            }}
                          >
                            View Details
                          </button>
                        </td>

                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan="11">
                        No orders have been registered yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>

            </div>

          </section>

          {/* SELECTED ORDER DETAILS */}

          {selectedOrder && (
            <section
              className="panel"
              style={{ marginTop: "24px" }}
            >

              <div className="panel-heading">
                <div>
                  <h3>Order Details</h3>
                  <p>{selectedOrder.order_reference}</p>
                </div>

                <button
                  className="text-button"
                  onClick={() => setSelectedOrder(null)}
                >
                  Close ✕
                </button>
              </div>

              <p>
                <strong>Vendor:</strong>{" "}
                {selectedOrder.vendor_name || "—"}
              </p>

              <p>
                <strong>Customer:</strong>{" "}
                {selectedOrder.customer_name}
              </p>

              <p>
                <strong>Phone:</strong>{" "}
                {selectedOrder.customer_phone}
              </p>

              <p>
                <strong>Fulfilment:</strong>{" "}
                {readable(selectedOrder.fulfillment_method)}
              </p>

              <p>
                <strong>Status:</strong>{" "}
                {readable(selectedOrder.status)}
              </p>

              <p>
                <strong>Destination:</strong>{" "}
                {selectedOrder.delivery_address ||
                  selectedOrder.destination_city ||
                  "Customer pickup"}
              </p>

              <p>
                <strong>Notes:</strong>{" "}
                {selectedOrder.notes || "No notes provided"}
              </p>

              {/* PAYMENT SUMMARY */}

              <h4>Payment Summary</h4>

              <p>
                <strong>Order total:</strong>{" "}
                {money(selectedOrder.order_total)}
              </p>

              <p>
                <strong>Confirmed paid:</strong>{" "}
                {money(selectedOrder.amount_paid)}
              </p>

              <p>
                <strong>Pending confirmation:</strong>{" "}
                {money(selectedOrder.pending_payment_amount)}
              </p>

              <p>
                <strong>Balance due:</strong>{" "}
                {money(selectedOrder.balance_due)}
              </p>

              <p>
                <strong>Balance collector:</strong>{" "}
                {readable(selectedOrder.balance_collection_by)}
              </p>

              <p>
                <strong>Expected payment method:</strong>{" "}
                {readable(selectedOrder.expected_payment_method)}
              </p>

              {/* PAYMENT HISTORY */}

              <h4>Payment History</h4>

              {selectedOrder.payments?.length > 0 ? (
                selectedOrder.payments.map((payment) => (
                  <div
                    key={payment.id}
                    style={{
                      borderBottom: "1px solid #e5e7eb",
                      padding: "10px 0",
                    }}
                  >

                    <p>
                      <strong>{money(payment.amount)}</strong>
                      {" · "}
                      {readable(payment.payment_method)}
                      {" · "}
                      <span
                       className={`status payment-status ${statusClass(
  payment.status
)}`}
                      >
                        {readable(payment.status)}
                      </span>
                    </p>

                    <p>
                      Transaction reference:{" "}
                      {payment.transaction_reference || "—"}
                    </p>

                    <p>
                      Collected by:{" "}
                      {readable(payment.collected_by_party)}
                    </p>

                    <p>
                      Reported by:{" "}
                      {payment.recorded_by_username || "—"}
                      {" · "}
                      {dateTime(payment.recorded_at)}
                    </p>

                    {payment.notes && (
                      <p>Notes: {payment.notes}</p>
                    )}

                  </div>
                ))
              ) : (
                <p>No payment records for this order.</p>
              )}

              {/* PRODUCTS ORDERED */}

              <h4>Products Ordered</h4>

              {selectedOrder.items?.map((item) => (
                <p key={item.id}>
                  Product: {item.product_name || item.product}
                  {" | "}
                  Quantity: {item.quantity}
                  {" | "}
                  Subtotal: {money(item.subtotal)}
                </p>
              ))}

              {/* MANAGEMENT ACTIONS */}

              <div style={{ marginTop: "24px" }}>
                <h4>Management Actions</h4>

                {renderOrderActions(selectedOrder)}
              </div>

            </section>
          )}

        </>
      )}

    </div>
  );
}

export default Orders;
