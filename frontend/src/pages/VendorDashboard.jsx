import { useEffect, useState } from "react";

const BASE_URL = "http://localhost:8000";

const menuItems = [
  { id: "dashboard", label: "Dashboard", icon: "⌂" },
  { id: "inventory", label: "My Inventory", icon: "▤" },
  { id: "intake", label: "Stock Intake", icon: "＋" },
  { id: "orders", label: "Orders", icon: "▣" },
  { id: "deliveries", label: "Deliveries", icon: "➤" },
  { id: "rentals", label: "My Rentals", icon: "KSh" },
  { id: "account", label: "My Account", icon: "◎" },
];

const emptyData = {
  shelves: [],
  products: [],
  movements: [],
  intakes: [],
  orders: [],
  assignments: [],
  pickups: [],
  courierDispatches: [],
  invoices: [],
};

function getList(value) {
  if (Array.isArray(value)) return value;
  if (Array.isArray(value?.results)) return value.results;
  return [];
}

function money(value) {
  return `KSh ${Number(value || 0).toLocaleString("en-KE")}`;
}

function date(value) {
  if (!value) return "—";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "—";
  return parsed.toLocaleDateString("en-KE", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function display(value) {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "object") {
    return value.name || value.shelf_code || value.id || "—";
  }
  return String(value).replaceAll("_", " ");
}

function statusClass(value) {
  const status = String(value || "").toUpperCase();

  // Paid and completed statuses - Green
  if (
    ["PAID", "COMPLETED", "COLLECTED", "DELIVERED", "DISPATCHED", "ACTIVE", "VERIFIED"].includes(status)
  ) {
    return "vendor-status-active";
  }

  // Unpaid and overdue statuses - Red
  if (
    ["UNPAID", "OVERDUE", "FAILED", "CANCELLED", "REJECTED"].includes(status)
  ) {
    return "vendor-status-overdue";
  }

  // Partially paid and pending statuses - Amber
  return "vendor-status-pending";
}

function getCsrfToken() {
  return document.cookie
    .split("; ")
    .find((row) => row.startsWith("csrftoken="))
    ?.split("=")[1];
}

async function readResponse(response) {
  const text = await response.text();
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    return { detail: text };
  }
}

function apiError(payload, fallback) {
  if (payload?.detail) return payload.detail;
  if (payload && typeof payload === "object") {
    return Object.entries(payload)
      .map(([field, messages]) => {
        const message = Array.isArray(messages) ? messages.join(" ") : String(messages);
        return `${field}: ${message}`;
      })
      .join(" | ") || fallback;
  }
  return fallback;
}

function VendorDashboard() {
  const [user, setUser] = useState(null);
  const [section, setSection] = useState("dashboard");
  const [data, setData] = useState(emptyData);
  const [loading, setLoading] = useState(true);
  const [loggingOut, setLoggingOut] = useState(false);
  const [error, setError] = useState("");

  // Stock intake form state
  const [intakeRows, setIntakeRows] = useState([
    { product: "", quantity: "1" },
  ]);
  const [intakeNotes, setIntakeNotes] = useState("");
  const [submittingIntake, setSubmittingIntake] = useState(false);
  const [intakeMessage, setIntakeMessage] = useState("");
  const [intakeError, setIntakeError] = useState("");

  // Customer order form state
  const [orderForm, setOrderForm] = useState({
    customer_name: "",
    customer_phone: "",
    fulfillment_method: "LOCAL_DELIVERY",
    delivery_address: "",
    destination_city: "",
    notes: "",
    // Payment already received by the vendor
    reported_amount_paid: "0",
    reported_payment_method: "",
    reported_transaction_reference: "",
    // Who should collect any remaining balance?
    balance_collection_by: "VENDOR",
    expected_payment_method: "",
  });
  const [orderRows, setOrderRows] = useState([
    { product_id: "", quantity: "1" },
  ]);
  const [submittingOrder, setSubmittingOrder] = useState(false);
  const [orderMessage, setOrderMessage] = useState("");
  const [orderError, setOrderError] = useState("");

  // M-Pesa rental payment state
  const [selectedRentalInvoice, setSelectedRentalInvoice] = useState(null);
  const [rentalPhone, setRentalPhone] = useState("");
  const [rentalAmount, setRentalAmount] = useState("");
  const [submittingRentalPayment, setSubmittingRentalPayment] = useState(false);
  const [rentalPaymentMessage, setRentalPaymentMessage] = useState("");
  const [rentalPaymentError, setRentalPaymentError] = useState("");

  useEffect(() => {
    loadDashboard();
    // Initial dashboard load only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function loadDashboard(options = {}) {
    const showLoader = options.showLoader !== false;

    try {
      if (showLoader) setLoading(true);
      setError("");

      const userResponse = await fetch(`${BASE_URL}/api/auth/me/`, {
        credentials: "include",
      });

      const currentUser = await readResponse(userResponse);

      if (!userResponse.ok) {
        throw new Error(apiError(
          currentUser,
          "Unable to load your account. Please log in again."
        ));
      }

      if (currentUser.role !== "VENDOR") {
        throw new Error("This dashboard is for vendors only.");
      }

      const endpoints = {
        shelves: "/api/inventory/shelves/",
        products: "/api/inventory/products/",
        movements: "/api/inventory/stock-movements/",
        intakes: "/api/inventory/stock-intakes/",
        orders: "/api/fulfillment/orders/",
        assignments: "/api/fulfillment/rider-assignments/",
        pickups: "/api/fulfillment/pickups/",
        courierDispatches: "/api/fulfillment/courier-dispatches/",
        invoices: "/api/rentals/invoices/",
      };

      const results = await Promise.all(
        Object.entries(endpoints).map(async ([key, endpoint]) => {
          const response = await fetch(`${BASE_URL}${endpoint}`, {
            credentials: "include",
          });
          const payload = await readResponse(response);

          if (!response.ok) {
            throw new Error(apiError(
              payload,
              `Unable to load ${key.replaceAll(/([A-Z])/g, " $1").toLowerCase()}.`
            ));
          }

          return [key, getList(payload)];
        })
      );

      setUser(currentUser);
      setData({ ...emptyData, ...Object.fromEntries(results) });
      // Use the vendor's registered business phone as the initial STK number.
      setRentalPhone((current) => current || currentUser.vendor?.business_phone || "");
    } catch (err) {
      console.error("Vendor dashboard error:", err);
      setError(err.message || "Something went wrong while loading the dashboard.");
    } finally {
      if (showLoader) setLoading(false);
    }
  }

  async function handleLogout() {
    try {
      setLoggingOut(true);
      setError("");

      const csrfResponse = await fetch(`${BASE_URL}/api/csrf/`, {
        credentials: "include",
      });

      if (!csrfResponse.ok) {
        throw new Error("Unable to prepare logout.");
      }

      const csrfToken = getCsrfToken();
      if (!csrfToken) {
        throw new Error("CSRF token not found. Please refresh and try again.");
      }

      const response = await fetch(`${BASE_URL}/api/auth/logout/`, {
        method: "POST",
        credentials: "include",
        headers: {
          "X-CSRFToken": decodeURIComponent(csrfToken),
        },
      });

      const payload = await readResponse(response);
      if (!response.ok) {
        throw new Error(apiError(payload, "Logout failed. Please try again."));
      }

      window.location.href = "/";
    } catch (err) {
      setError(err.message);
      setLoggingOut(false);
    }
  }

  function addIntakeRow() {
    setIntakeRows((rows) => [...rows, { product: "", quantity: "1" }]);
  }

  function updateIntakeRow(index, field, value) {
    setIntakeRows((rows) =>
      rows.map((row, rowIndex) =>
        rowIndex === index ? { ...row, [field]: value } : row
      )
    );
  }

  function removeIntakeRow(index) {
    setIntakeRows((rows) =>
      rows.length <= 1 ? rows : rows.filter((_, rowIndex) => rowIndex !== index)
    );
  }

  async function submitStockIntake(event) {
    event.preventDefault();
    setIntakeMessage("");
    setIntakeError("");

    const validRows = intakeRows.map((row) => ({
      product: Number(row.product),
      quantity: Number(row.quantity),
    }));

    if (validRows.some((row) => !row.product || !Number.isInteger(row.quantity) || row.quantity <= 0)) {
      setIntakeError("Select a product and enter a whole-number quantity greater than zero for every row.");
      return;
    }

    if (new Set(validRows.map((row) => row.product)).size !== validRows.length) {
      setIntakeError("Each product can only appear once in a stock intake. Combine its quantity into one row.");
      return;
    }

    try {
      setSubmittingIntake(true);

      const csrfResponse = await fetch(`${BASE_URL}/api/csrf/`, {
        credentials: "include",
      });
      if (!csrfResponse.ok) {
        throw new Error("Unable to prepare the submission. Refresh and try again.");
      }

      const csrfToken = getCsrfToken();
      if (!csrfToken) {
        throw new Error("CSRF token not found. Refresh the page and try again.");
      }

      const headers = {
        "Content-Type": "application/json",
        "X-CSRFToken": decodeURIComponent(csrfToken),
      };

      // The backend assigns vendor and submitted_by from the authenticated user.
      const intakeResponse = await fetch(`${BASE_URL}/api/inventory/stock-intakes/`, {
        method: "POST",
        credentials: "include",
        headers,
        body: JSON.stringify({ notes: intakeNotes }),
      });

      const intakePayload = await readResponse(intakeResponse);
      if (!intakeResponse.ok) {
        throw new Error(apiError(intakePayload, "Unable to create the stock intake."));
      }

      const intakeId = intakePayload.id;
      if (!intakeId) {
        throw new Error("The server created an intake but did not return its ID. Please refresh and check your intake history before trying again.");
      }

      // Add submitted product lines to the newly created intake.
      for (let index = 0; index < validRows.length; index += 1) {
        const row = validRows[index];

        const itemResponse = await fetch(`${BASE_URL}/api/inventory/stock-intake-items/`, {
          method: "POST",
          credentials: "include",
          headers,
          body: JSON.stringify({
            intake: intakeId,
            product: row.product,
            quantity_submitted: row.quantity,
          }),
        });

        const itemPayload = await readResponse(itemResponse);
        if (!itemResponse.ok) {
          throw new Error(
            `Intake #${intakeId} was created, but product line ${index + 1} could not be added. ${apiError(itemPayload, "Please contact management before resubmitting to avoid duplicate records.")}`
          );
        }
      }

      setIntakeMessage(
        `Stock intake #${intakeId} submitted successfully. It is now awaiting physical verification by ShelfSpace management.`
      );
      setIntakeRows([{ product: "", quantity: "1" }]);
      setIntakeNotes("");

      await loadDashboard({ showLoader: false });
      setSection("intake");
    } catch (err) {
      console.error("Stock intake submission error:", err);
      setIntakeError(err.message || "Unable to submit stock intake.");
      // Refresh the list because the intake record may have been created
      // even if one of its product lines failed.
      await loadDashboard({ showLoader: false });
    } finally {
      setSubmittingIntake(false);
    }
  }

  if (loading) {
    return (
      <div className="vendor-loading">
        <div className="vendor-loader" />
        <p>Loading your ShelfSpace portal...</p>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="vendor-error">
        <p>{error || "Unable to load your account."}</p>
        <button onClick={() => loadDashboard()}>Try Again</button>
      </div>
    );
  }

  const vendor = user.vendor || {};
  const outstandingInvoices = data.invoices.filter(
    (invoice) => Number(invoice.balance || 0) > 0
  );
  const totalOutstanding = data.invoices.reduce(
    (total, invoice) => total + Number(invoice.balance || 0),
    0
  );

  const latestInvoice = [...data.invoices].sort(
    (a, b) => new Date(b.period_start) - new Date(a.period_start)
  )[0];

  const nextInvoice = outstandingInvoices.length
    ? [...outstandingInvoices].sort(
        (a, b) => new Date(a.due_date) - new Date(b.due_date)
      )[0]
    : latestInvoice;

  const monthlyRent = latestInvoice
    ? Number(latestInvoice.shelf_count || 0) *
      Number(latestInvoice.rate_per_shelf || 2000)
    : data.shelves.length * 2000;

  const pageTitles = {
    dashboard: "Dashboard",
    inventory: "My Inventory",
    intake: "Stock Intake",
    orders: "Orders",
    deliveries: "Deliveries",
    rentals: "My Rentals",
    account: "My Account",
  };

  function renderDashboard() {
    return (
      <>
        <div className="vendor-page-heading">
          <div>
            <p className="vendor-eyebrow">BUSINESS OVERVIEW</p>
            <h1>Welcome back, {user.username}!</h1>
            <p>Here's what's happening with your business.</p>
          </div>
          <div className="vendor-date">
            <span>MEMBER SINCE</span>
            <strong>{date(user.member_since)}</strong>
          </div>
        </div>

        <section className="vendor-stats">
          <StatCard label="Active Shelves" value={data.shelves.length} icon="▤" note="Your allocated storage space" />
          <StatCard label="Products" value={data.products.length} icon="◇" note="Products in your inventory" />
          <StatCard label="Orders" value={data.orders.length} icon="▣" note="Your customer orders" />
          <StatCard label="Outstanding Rent" value={money(totalOutstanding)} icon="KSh" note="Total unpaid rental balance" />
        </section>

        <section className="vendor-information-grid">
          <div className="vendor-panel">
            <PanelHeading eyebrow="BUSINESS PROFILE" title="My Business" icon="▣" />
            <div className="vendor-business-name">{vendor.business_name || "Business name unavailable"}</div>
            <Detail label="Username" value={user.username} />
            <Detail label="Phone number" value={vendor.business_phone} />
            <Detail label="Email address" value={vendor.business_email} />
            <Detail label="Business location" value={vendor.business_address} />
            <Detail label="Member since" value={date(user.member_since)} />
            <Detail label="Account status" value={vendor.is_active ? "Active" : "Inactive"} badge />
          </div>

          <div className="vendor-panel">
            <PanelHeading eyebrow="RENTAL INFORMATION" title="My Shelf Rental" icon="KSh" />
            <div className="vendor-rent-amount">
              <span>Monthly rental amount</span>
              <h2>{money(monthlyRent)}</h2>
            </div>
            <Detail label="Allocated shelves" value={nextInvoice?.shelf_count ?? data.shelves.length} />
            <Detail label="Rental rate per shelf" value={money(nextInvoice?.rate_per_shelf ?? 2000)} />
            <Detail label="Invoice due date" value={date(nextInvoice?.due_date)} />
            <Detail label="Outstanding balance" value={money(totalOutstanding)} />
            <Detail
              label="Payment status"
              value={totalOutstanding === 0 ? "Paid" : nextInvoice?.status || "No invoice"}
              badge
            />
          </div>
        </section>

        <section className="vendor-quick-links">
          <h2>Quick access</h2>
          <div className="vendor-quick-grid">
            {menuItems.filter((item) => item.id !== "dashboard").map((item) => (
              <button key={item.id} onClick={() => setSection(item.id)}>
                <span>{item.icon}</span>
                <strong>{item.label}</strong>
                <small>Open section →</small>
              </button>
            ))}
          </div>
        </section>
      </>
    );
  }

  function renderInventory() {
    return (
      <>
        <SectionIntro title="My Inventory" subtitle="View your products and current stock records." />
        <section className="vendor-stats">
          <StatCard label="Products" value={data.products.length} icon="◇" />
          <StatCard label="Stock movements" value={data.movements.length} icon="↕" />
          <StatCard label="Allocated shelves" value={data.shelves.length} icon="▤" />
        </section>

        <div className="vendor-panel">
          <PanelHeading eyebrow="PRODUCT REGISTER" title="My Products" />
          {data.products.length === 0 ? (
            <EmptyState message="You don't have any products registered yet." />
          ) : (
            <div className="vendor-table-wrap">
              <table className="vendor-table">
                <thead>
                  <tr><th>Product</th><th>SKU</th><th>Shelf</th><th>Quantity</th></tr>
                </thead>
                <tbody>
                  {data.products.map((product) => (
                    <tr key={product.id}>
                      <td>{product.name || `Product #${product.id}`}</td>
                      <td>{display(product.sku)}</td>
                      <td>{display(product.shelf_code || product.shelf?.shelf_code || product.shelf)}</td>
                      <td>{display(product.quantity)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="vendor-panel">
          <PanelHeading eyebrow="INVENTORY HISTORY" title="Recent Stock Movements" />
          {data.movements.length === 0 ? (
            <EmptyState message="No stock movements recorded yet." />
          ) : (
            <div className="vendor-table-wrap">
              <table className="vendor-table">
                <thead><tr><th>Product</th><th>Movement</th><th>Quantity</th><th>Date</th></tr></thead>
                <tbody>
                  {data.movements.map((movement) => (
                    <tr key={movement.id}>
                      <td>
  {movement.product_name ||
    movement.product?.name ||
    data.products.find(
      (product) =>
        Number(product.id) ===
        Number(movement.product?.id ?? movement.product)
    )?.name ||
    `Product #${movement.product?.id ?? movement.product}`}
</td>
                      <td><Status value={movement.movement_type || movement.movement || movement.type} /></td>
                      <td>{display(movement.quantity)}</td>
                      <td>{date(movement.created_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </>
    );
  }

  function renderIntake() {
    return (
      <>
        <SectionIntro
          title="Stock Intake"
          subtitle="Submit incoming stock for physical verification by ShelfSpace management."
        />

        <div className="vendor-panel">
          <PanelHeading eyebrow="NEW STOCK SUBMISSION" title="Submit Incoming Stock" />

          {intakeMessage && <div className="intake-success">{intakeMessage}</div>}
          {intakeError && <div className="vendor-error-message">{intakeError}</div>}

          {data.products.length === 0 ? (
            <EmptyState message="You don't have any registered products yet. Please contact ShelfSpace management to register your products before submitting stock." />
          ) : (
            <form className="intake-form" onSubmit={submitStockIntake}>
              <p className="vendor-muted">
                Select the products you are bringing to ShelfSpace and enter the quantities.
                Management will physically count and verify the stock before updating your inventory.
              </p>

              <div className="intake-lines">
                {intakeRows.map((row, index) => (
                  <div className="intake-line" key={index}>
                    <div className="intake-field">
                      <label htmlFor={`intake-product-${index}`}>Product</label>
                      <select
                        id={`intake-product-${index}`}
                        value={row.product}
                        onChange={(event) => updateIntakeRow(index, "product", event.target.value)}
                        required
                        disabled={submittingIntake}
                      >
                        <option value="">Select a product</option>
                        {data.products.map((product) => (
                          <option key={product.id} value={product.id}>
                            {product.name} ({product.sku})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="intake-field">
                      <label htmlFor={`intake-quantity-${index}`}>Quantity being submitted</label>
                      <input
                        id={`intake-quantity-${index}`}
                        type="number"
                        min="1"
                        step="1"
                        value={row.quantity}
                        onChange={(event) => updateIntakeRow(index, "quantity", event.target.value)}
                        required
                        disabled={submittingIntake}
                      />
                    </div>

                    <button
                      type="button"
                      className="intake-remove-button"
                      onClick={() => removeIntakeRow(index)}
                      disabled={submittingIntake || intakeRows.length === 1}
                    >
                      Remove
                    </button>
                  </div>
                ))}
              </div>

              <button
                type="button"
                className="intake-add-button"
                onClick={addIntakeRow}
                disabled={submittingIntake}
              >
                + Add another product
              </button>

              <div className="intake-field intake-notes">
                <label htmlFor="intake-notes">Additional notes (optional)</label>
                <textarea
                  id="intake-notes"
                  rows="3"
                  value={intakeNotes}
                  onChange={(event) => setIntakeNotes(event.target.value)}
                  placeholder="Any details management should know..."
                  disabled={submittingIntake}
                />
              </div>

              <button
                type="submit"
                className="intake-submit-button"
                disabled={submittingIntake}
              >
                {submittingIntake ? "Submitting..." : "Submit Stock Intake"}
              </button>
            </form>
          )}
        </div>

        <div className="vendor-panel">
          <PanelHeading eyebrow="SUBMISSION HISTORY" title="My Stock Intakes" />
          <p className="vendor-muted">
            Submitted quantities do not enter your available stock until management verifies them.
          </p>

          {data.intakes.length === 0 ? (
            <EmptyState message="You haven't submitted any stock intakes yet." />
          ) : (
            <div className="vendor-table-wrap">
              <table className="vendor-table">
                <thead>
                  <tr><th>Intake</th><th>Submitted</th><th>Products</th><th>Status</th><th>Verified</th></tr>
                </thead>
                <tbody>
                  {data.intakes.map((intake) => (
                    <tr key={intake.id}>
                      <td>Intake #{intake.id}</td>
                      <td>{date(intake.submitted_at)}</td>
                      <td>{intake.items?.length ?? "—"}</td>
                      <td><Status value={intake.status} /></td>
                      <td>{date(intake.verified_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </>
    );
  }

  function updateOrderField(field, value) {
    setOrderForm((current) => ({ ...current, [field]: value }));
  }

  function updateOrderRow(index, field, value) {
    setOrderRows((rows) =>
      rows.map((row, rowIndex) =>
        rowIndex === index ? { ...row, [field]: value } : row
      )
    );
  }

  function addOrderRow() {
    setOrderRows((rows) => [...rows, { product_id: "", quantity: "1" }]);
  }

  function removeOrderRow(index) {
    setOrderRows((rows) =>
      rows.length <= 1 ? rows : rows.filter((_, rowIndex) => rowIndex !== index)
    );
  }

  async function submitCustomerOrder(event) {
    event.preventDefault();
    setOrderMessage("");
    setOrderError("");

    const items = orderRows.map((row) => ({
      product_id: Number(row.product_id),
      quantity: Number(row.quantity),
    }));

    if (!orderForm.customer_name.trim() || !orderForm.customer_phone.trim()) {
      setOrderError("Enter the customer's name and phone number.");
      return;
    }

    if (items.some((item) =>
      !item.product_id || !Number.isInteger(item.quantity) || item.quantity <= 0
    )) {
      setOrderError("Select a product and enter a whole-number quantity greater than zero for every item.");
      return;
    }

    if (new Set(items.map((item) => item.product_id)).size !== items.length) {
      setOrderError("Each product can only appear once. Combine quantities for duplicate products.");
      return;
    }

    if (
      orderForm.fulfillment_method === "LOCAL_DELIVERY" &&
      !orderForm.delivery_address.trim()
    ) {
      setOrderError("Enter the delivery address for a local delivery.");
      return;
    }

    if (
      orderForm.fulfillment_method === "COURIER" &&
      !orderForm.destination_city.trim()
    ) {
      setOrderError("Enter the destination city for a courier order.");
      return;
    }

    try {
      setSubmittingOrder(true);

      const csrfResponse = await fetch(`${BASE_URL}/api/csrf/`, {
        credentials: "include",
      });
      if (!csrfResponse.ok) {
        throw new Error("Unable to prepare the order. Refresh and try again.");
      }

      const csrfToken = getCsrfToken();
      if (!csrfToken) {
        throw new Error("CSRF token not found. Refresh the page and try again.");
      }

      const payload = {
        ...orderForm,
        customer_name: orderForm.customer_name.trim(),
        customer_phone: orderForm.customer_phone.trim(),
        delivery_address: orderForm.fulfillment_method === "LOCAL_DELIVERY"
          ? orderForm.delivery_address.trim()
          : "",
        destination_city: orderForm.fulfillment_method === "COURIER"
          ? orderForm.destination_city.trim()
          : "",
        notes: orderForm.notes.trim(),
        reported_amount_paid: orderForm.reported_amount_paid || "0",
        reported_payment_collected_by: Number(orderForm.reported_amount_paid) > 0
  ? "VENDOR"
  : undefined,
        reported_payment_method: Number(orderForm.reported_amount_paid) > 0
          ? orderForm.reported_payment_method
          : undefined,
        reported_transaction_reference: Number(orderForm.reported_amount_paid) > 0
          ? orderForm.reported_transaction_reference.trim()
          : "",
        balance_collection_by: orderForm.balance_collection_by,
        expected_payment_method: orderForm.expected_payment_method,
        items,
      };

      const response = await fetch(`${BASE_URL}/api/fulfillment/orders/`, {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          "X-CSRFToken": decodeURIComponent(csrfToken),
        },
        body: JSON.stringify(payload),
      });

      const responsePayload = await readResponse(response);
      if (!response.ok) {
        throw new Error(apiError(responsePayload, "Unable to submit the customer order."));
      }

      const reference = responsePayload.order_reference || `Order #${responsePayload.id}`;
      setOrderMessage(`${reference} was submitted successfully.`);
      setOrderForm({
        customer_name: "",
        customer_phone: "",
        fulfillment_method: "LOCAL_DELIVERY",
        delivery_address: "",
        destination_city: "",
        notes: "",
        reported_amount_paid: "0",
        reported_payment_method: "",
        reported_transaction_reference: "",
        balance_collection_by: "VENDOR",
        expected_payment_method: "",
      });
      setOrderRows([{ product_id: "", quantity: "1" }]);
      await loadDashboard({ showLoader: false });
    } catch (err) {
      console.error("Customer order submission error:", err);
      setOrderError(err.message || "Unable to submit the customer order.");
      await loadDashboard({ showLoader: false });
    } finally {
      setSubmittingOrder(false);
    }
  }

  function renderOrders() {
    return (
      <>
        <SectionIntro title="My Orders" subtitle="Submit customer orders and monitor their fulfilment progress." />

        <div className="vendor-panel">
          <PanelHeading eyebrow="NEW ORDER" title="Submit Customer Order" />
          {orderMessage && <div className="intake-success">{orderMessage}</div>}
          {orderError && <div className="vendor-error-message">{orderError}</div>}

          {data.products.length === 0 ? (
            <EmptyState message="You need registered products before you can submit customer orders. Please contact ShelfSpace management." />
          ) : (
            <form className="intake-form" onSubmit={submitCustomerOrder}>
              <div className="intake-lines">
                <div className="intake-field">
                  <label htmlFor="order-customer-name">Customer name</label>
                  <input
                    id="order-customer-name"
                    type="text"
                    value={orderForm.customer_name}
                    onChange={(event) => updateOrderField("customer_name", event.target.value)}
                    required
                    disabled={submittingOrder}
                  />
                </div>

                <div className="intake-field">
                  <label htmlFor="order-customer-phone">Customer phone</label>
                  <input
                    id="order-customer-phone"
                    type="tel"
                    value={orderForm.customer_phone}
                    onChange={(event) => updateOrderField("customer_phone", event.target.value)}
                    required
                    disabled={submittingOrder}
                  />
                </div>

                <div className="intake-field">
                  <label htmlFor="order-method">Fulfilment method</label>
                  <select
                    id="order-method"
                    value={orderForm.fulfillment_method}
                    onChange={(event) => updateOrderField("fulfillment_method", event.target.value)}
                    disabled={submittingOrder}
                  >
                    <option value="LOCAL_DELIVERY">Local delivery</option>
                    <option value="CUSTOMER_PICKUP">Customer pickup</option>
                    <option value="COURIER">Upcountry courier</option>
                  </select>
                </div>

                {orderForm.fulfillment_method === "LOCAL_DELIVERY" && (
                  <div className="intake-field">
                    <label htmlFor="order-address">Delivery address</label>
                    <input
                      id="order-address"
                      type="text"
                      value={orderForm.delivery_address}
                      onChange={(event) => updateOrderField("delivery_address", event.target.value)}
                      required
                      disabled={submittingOrder}
                    />
                  </div>
                )}

                {orderForm.fulfillment_method === "COURIER" && (
                  <div className="intake-field">
                    <label htmlFor="order-city">Destination city / town</label>
                    <input
                      id="order-city"
                      type="text"
                      value={orderForm.destination_city}
                      onChange={(event) => updateOrderField("destination_city", event.target.value)}
                      required
                      disabled={submittingOrder}
                    />
                  </div>
                )}
              </div>

              <div className="vendor-panel">
                <PanelHeading eyebrow="CUSTOMER PAYMENT" title="Payment Details" />
                <p className="vendor-muted">
                  Record any amount the customer has already paid to you. Vendor-reported
                  payments remain pending until ShelfSpace management confirms them.
                </p>

                <div className="intake-lines">
                  <div className="intake-field">
                    <label htmlFor="order-amount-paid">Amount already paid (KSh)</label>
                    <input
                      id="order-amount-paid"
                      type="number"
                      min="0"
                      step="0.01"
                      value={orderForm.reported_amount_paid}
                      onChange={(event) => updateOrderField("reported_amount_paid", event.target.value)}
                      required
                      disabled={submittingOrder}
                    />
                  </div>

                  {Number(orderForm.reported_amount_paid) > 0 && (
                    <>
                      <div className="intake-field">
                        <label htmlFor="order-payment-method">Payment method used</label>
                        <select
                          id="order-payment-method"
                          value={orderForm.reported_payment_method}
                          onChange={(event) => updateOrderField("reported_payment_method", event.target.value)}
                          required
                          disabled={submittingOrder}
                        >
                          <option value="">Select payment method</option>
                          <option value="MPESA">M-Pesa</option>
                          <option value="CASH">Cash</option>
                          <option value="BANK">Bank transfer</option>
                        </select>
                      </div>

                      {orderForm.reported_payment_method === "MPESA" && (
                        <div className="intake-field">
                          <label htmlFor="order-mpesa-reference">M-Pesa transaction code</label>
                          <input
                            id="order-mpesa-reference"
                            type="text"
                            value={orderForm.reported_transaction_reference}
                            onChange={(event) => updateOrderField("reported_transaction_reference", event.target.value)}
                            placeholder="e.g. QWE1234567"
                            required
                            disabled={submittingOrder}
                          />
                        </div>
                      )}
                    </>
                  )}

                  <div className="intake-field">
                    <label htmlFor="order-balance-collector">Who will collect the remaining balance?</label>
                    <select
                      id="order-balance-collector"
                      value={orderForm.balance_collection_by}
                      onChange={(event) => updateOrderField("balance_collection_by", event.target.value)}
                      disabled={submittingOrder}
                    >
                      <option value="VENDOR">Vendor</option>
                      <option value="RIDER">ShelfSpace rider</option>
                      <option value="SHELFSPACE">ShelfSpace management</option>
                    </select>
                  </div>

                  <div className="intake-field">
                    <label htmlFor="order-expected-payment">Expected payment method for the balance</label>
                    <select
                      id="order-expected-payment"
                      value={orderForm.expected_payment_method}
                      onChange={(event) => updateOrderField("expected_payment_method", event.target.value)}
                      disabled={submittingOrder}
                    >
                      <option value="">Not yet decided</option>
                      <option value="MPESA">M-Pesa</option>
                      <option value="CASH">Cash</option>
                      <option value="BANK">Bank transfer</option>
                    </select>
                  </div>
                </div>
              </div>

              <div className="intake-lines">
                {orderRows.map((row, index) => (
                  <div className="intake-line" key={index}>
                    <div className="intake-field">
                      <label htmlFor={`order-product-${index}`}>Product</label>
                      <select
                        id={`order-product-${index}`}
                        value={row.product_id}
                        onChange={(event) => updateOrderRow(index, "product_id", event.target.value)}
                        required
                        disabled={submittingOrder}
                      >
                        <option value="">Select a product</option>
                        {data.products.map((product) => (
                          <option key={product.id} value={product.id}>
                            {product.name} — available: {product.quantity}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="intake-field">
                      <label htmlFor={`order-quantity-${index}`}>Quantity</label>
                      <input
                        id={`order-quantity-${index}`}
                        type="number"
                        min="1"
                        step="1"
                        value={row.quantity}
                        onChange={(event) => updateOrderRow(index, "quantity", event.target.value)}
                        required
                        disabled={submittingOrder}
                      />
                    </div>
                    <button
                      type="button"
                      className="intake-remove-button"
                      onClick={() => removeOrderRow(index)}
                      disabled={submittingOrder || orderRows.length === 1}
                    >
                      Remove
                    </button>
                  </div>
                ))}
              </div>

              <button
                type="button"
                className="intake-add-button"
                onClick={addOrderRow}
                disabled={submittingOrder}
              >
                + Add another product
              </button>

              <div className="intake-field intake-notes">
                <label htmlFor="order-notes">Additional notes (optional)</label>
                <textarea
                  id="order-notes"
                  rows="3"
                  value={orderForm.notes}
                  onChange={(event) => updateOrderField("notes", event.target.value)}
                  placeholder="Any instructions for ShelfSpace management..."
                  disabled={submittingOrder}
                />
              </div>

              <p className="vendor-muted">
                Orders are submitted to ShelfSpace management for processing. Available stock is checked by the system.
              </p>

              <button
                type="submit"
                className="intake-submit-button"
                disabled={submittingOrder}
              >
                {submittingOrder ? "Submitting order..." : "Submit Customer Order"}
              </button>
            </form>
          )}
        </div>

        <div className="vendor-panel">
          <PanelHeading eyebrow="ORDER MANAGEMENT" title="Customer Orders" />
          {data.orders.length === 0 ? (
            <EmptyState message="You don't have any customer orders yet." />
          ) : (
            <div className="vendor-table-wrap">
              <table className="vendor-table">
                <thead>
                  <tr><th>Order reference</th><th>Customer</th><th>Method</th><th>Order total</th><th>Paid</th><th>Balance</th><th>Payment</th><th>Status</th><th>Date</th></tr>
                </thead>
                <tbody>
                  {data.orders.map((order) => (
                    <tr key={order.id}>
                      <td>{order.order_reference || `Order #${order.id}`}</td>
                      <td>{order.customer_name}</td>
                      <td>{display(order.fulfillment_method)}</td>
                      <td>{money(order.order_total)}</td>
                      <td>{money(order.amount_paid)}</td>
                      <td>{money(order.balance_due)}</td>
                      <td><Status value={order.payment_status} /></td>
                      <td><Status value={order.status} /></td>
                      <td>{date(order.created_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </>
    );
  }

  function renderDeliveries() {
    return (
      <>
        <SectionIntro title="Deliveries" subtitle="Track local deliveries, customer pickups and courier dispatches." />

        <div className="vendor-panel">
          <PanelHeading eyebrow="LOCAL DELIVERY" title="Rider Assignments" />
          {data.assignments.length === 0 ? (
            <EmptyState message="No rider assignments to display." />
          ) : (
            <div className="vendor-table-wrap">
              <table className="vendor-table">
                <thead><tr><th>Order</th><th>Customer</th><th>Rider</th><th>Status</th></tr></thead>
                <tbody>
                  {data.assignments.map((item) => (
                    <tr key={item.id}>
                      <td>{item.order_reference || `Order #${item.order}`}</td>
                      <td>{item.customer_name}</td>
                      <td>{item.rider_username || "Not assigned"}</td>
                      <td><Status value={item.status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="vendor-panel">
          <PanelHeading eyebrow="CUSTOMER COLLECTION" title="Customer Pickups" />
          {data.pickups.length === 0 ? (
            <EmptyState message="No customer pickups to display." />
          ) : (
            <div className="vendor-table-wrap">
              <table className="vendor-table">
                <thead><tr><th>Pickup reference</th><th>Customer</th><th>Phone</th><th>Status</th></tr></thead>
                <tbody>
                  {data.pickups.map((item) => (
                    <tr key={item.id}>
                      <td>{item.pickup_reference}</td>
                      <td>{item.customer_name}</td>
                      <td>{item.customer_phone}</td>
                      <td><Status value={item.status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="vendor-panel">
          <PanelHeading eyebrow="UPCOUNTRY DELIVERY" title="Courier Dispatches" />
          {data.courierDispatches.length === 0 ? (
            <EmptyState message="No courier dispatches to display." />
          ) : (
            <div className="vendor-table-wrap">
              <table className="vendor-table">
                <thead><tr><th>Order</th><th>Courier</th><th>Destination</th><th>Receipt</th><th>Status</th></tr></thead>
                <tbody>
                  {data.courierDispatches.map((item) => (
                    <tr key={item.id}>
                      <td>{item.order_reference || `Order #${item.order}`}</td>
                      <td>{item.courier_name}</td>
                      <td>{item.destination_city}</td>
                      <td>{display(item.dispatch_receipt_reference)}</td>
                      <td><Status value={item.status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </>
    );
  }

  function startRentalPayment(invoice) {
    setSelectedRentalInvoice(invoice);
    setRentalAmount(String(Math.floor(Number(invoice.balance || 0))));
    setRentalPaymentMessage("");
    setRentalPaymentError("");
  }

  async function submitRentalPayment(event) {
    event.preventDefault();
    setRentalPaymentMessage("");
    setRentalPaymentError("");

    if (!selectedRentalInvoice) {
      setRentalPaymentError("Select a rental invoice first.");
      return;
    }

    const amount = Number(rentalAmount);
    const balance = Number(selectedRentalInvoice.balance || 0);

    if (!/^((\+?254)|0)?[17]\d{8}$/.test(rentalPhone.trim().replace(/[\s-]/g, ""))) {
      setRentalPaymentError("Enter a valid Kenyan M-Pesa number, for example 0712345678 or 254712345678.");
      return;
    }

    if (!Number.isInteger(amount) || amount < 1 || amount > balance) {
      setRentalPaymentError(`Enter a whole-number amount between KSh 1 and ${money(balance)}.`);
      return;
    }

    try {
      setSubmittingRentalPayment(true);

      const csrfResponse = await fetch(`${BASE_URL}/api/csrf/`, {
        credentials: "include",
      });
      if (!csrfResponse.ok) {
        throw new Error("Unable to prepare the payment. Refresh and try again.");
      }

      const csrfToken = getCsrfToken();
      if (!csrfToken) {
        throw new Error("CSRF token not found. Refresh the page and try again.");
      }

      const response = await fetch(`${BASE_URL}/api/finance/mpesa/stk-push/`, {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          "X-CSRFToken": decodeURIComponent(csrfToken),
        },
        body: JSON.stringify({
          payment_type: "RENTAL",
          invoice: selectedRentalInvoice.id,
          phone: rentalPhone.trim().replace(/[\s-]/g, ""),
          amount,
        }),
      });

      const payload = await readResponse(response);
      if (!response.ok && response.status !== 202) {
        throw new Error(apiError(payload, "Unable to initiate the M-Pesa payment."));
      }

      setRentalPaymentMessage(
        payload.message || "M-Pesa payment request submitted. Check your phone."
      );
      setSelectedRentalInvoice(null);
      setRentalAmount("");
      await loadDashboard({ showLoader: false });
    } catch (err) {
      setRentalPaymentError(err.message || "Unable to initiate the M-Pesa payment.");
    } finally {
      setSubmittingRentalPayment(false);
    }
  }

  function renderRentals() {
    return (
      <>
        <SectionIntro title="My Rentals" subtitle="Review your rental invoices, due dates, payments and balances." />
        <section className="vendor-stats">
          <StatCard label="Monthly Rent" value={money(monthlyRent)} icon="KSh" />
          <StatCard label="Outstanding Balance" value={money(totalOutstanding)} icon="!" />
          <StatCard label="Invoices" value={data.invoices.length} icon="▤" />
          <StatCard label="Unpaid Invoices" value={outstandingInvoices.length} icon="◷" />
        </section>

        <div className="vendor-panel">
          <PanelHeading eyebrow="BILLING HISTORY" title="Rental Invoices" />
          {rentalPaymentMessage && <div className="intake-success" role="status">{rentalPaymentMessage}</div>}
          {rentalPaymentError && <div className="vendor-error-message" role="alert">{rentalPaymentError}</div>}
          {data.invoices.length === 0 ? (
            <EmptyState message="No rental invoices have been issued yet." />
          ) : (
            <div className="vendor-table-wrap">
              <table className="vendor-table">
                <thead>
                  <tr><th>Period</th><th>Shelves</th><th>Total</th><th>Paid</th><th>Balance</th><th>Due date</th><th>Status</th><th>Payment</th></tr>
                </thead>
                <tbody>
                  {data.invoices.map((invoice) => (
                    <tr key={invoice.id}>
                      <td>{date(invoice.period_start)} – {date(invoice.period_end)}</td>
                      <td>{invoice.shelf_count}</td>
                      <td>{money(invoice.total_amount)}</td>
                      <td>{money(invoice.amount_paid)}</td>
                      <td>{money(invoice.balance)}</td>
                      <td>{date(invoice.due_date)}</td>
                      <td><Status value={invoice.status} /></td>
                      <td>
                        {Number(invoice.balance || 0) > 0 ? (
                          <button
                            type="button"
                            className="intake-add-button"
                            onClick={() => startRentalPayment(invoice)}
                            disabled={submittingRentalPayment}
                          >
                            Pay with M-Pesa
                          </button>
                        ) : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {selectedRentalInvoice && (
          <div className="vendor-panel">
            <PanelHeading eyebrow="SECURE PAYMENT" title="Pay Rental Invoice with M-Pesa" />
            <p className="vendor-muted">
              Invoice #{selectedRentalInvoice.id} · Outstanding balance: {money(selectedRentalInvoice.balance)}.
              You can pay the full balance or a smaller partial amount. An STK prompt will be sent to the phone number below.
            </p>
            <form className="intake-form" onSubmit={submitRentalPayment}>
              <div className="intake-lines">
                <div className="intake-field">
                  <label htmlFor="rental-mpesa-phone">M-Pesa phone number</label>
                  <input
                    id="rental-mpesa-phone"
                    type="tel"
                    value={rentalPhone}
                    onChange={(event) => setRentalPhone(event.target.value)}
                    placeholder="0712345678"
                    autoComplete="tel"
                    required
                    disabled={submittingRentalPayment}
                  />
                </div>
                <div className="intake-field">
                  <label htmlFor="rental-mpesa-amount">Amount to pay (KSh)</label>
                  <input
                    id="rental-mpesa-amount"
                    type="number"
                    min="1"
                    max={Math.floor(Number(selectedRentalInvoice.balance || 0))}
                    step="1"
                    value={rentalAmount}
                    onChange={(event) => setRentalAmount(event.target.value)}
                    required
                    disabled={submittingRentalPayment}
                  />
                </div>
              </div>
              <p className="vendor-muted">Your invoice will only be marked paid after Safaricom confirms the transaction. Do not submit another payment while this request is being processed.</p>
              <div className="intake-lines">
                <button type="submit" className="intake-submit-button" disabled={submittingRentalPayment}>
                  {submittingRentalPayment ? "Sending STK prompt..." : "Send M-Pesa STK Prompt"}
                </button>
                <button type="button" className="intake-remove-button" onClick={() => setSelectedRentalInvoice(null)} disabled={submittingRentalPayment}>
                  Cancel
                </button>
              </div>
            </form>
          </div>
        )}
      </>
    );
  }

  function renderAccount() {
    return (
      <>
        <SectionIntro title="My Account" subtitle="Your ShelfSpace membership and registered business details." />
        <div className="vendor-panel">
          <PanelHeading eyebrow="ACCOUNT DETAILS" title={vendor.business_name || "Business Profile"} />
          <Detail label="Username" value={user.username} />
          <Detail label="Business name" value={vendor.business_name} />
          <Detail label="Business phone" value={vendor.business_phone} />
          <Detail label="Business email" value={vendor.business_email} />
          <Detail label="Business address" value={vendor.business_address} />
          <Detail label="Member since" value={date(user.member_since)} />
          <Detail label="Account status" value={vendor.is_active ? "Active" : "Inactive"} badge />
        </div>
      </>
    );
  }

  const pageRenderers = {
    dashboard: renderDashboard,
    inventory: renderInventory,
    intake: renderIntake,
    orders: renderOrders,
    deliveries: renderDeliveries,
    rentals: renderRentals,
    account: renderAccount,
  };

  return (
    <div className="vendor-layout">
      <aside className="vendor-sidebar">
        <div className="vendor-sidebar-brand">
          <div className="vendor-brand-icon">S</div>
          <div>
            <h2>ShelfSpace</h2>
            <span>VENDOR PORTAL</span>
          </div>
        </div>

        <div className="vendor-sidebar-label">WORKSPACE</div>

        <nav className="vendor-navigation">
          {menuItems.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`vendor-nav-item ${section === item.id ? "active" : ""}`}
              onClick={() => setSection(item.id)}
            >
              <span className="vendor-nav-icon">{item.icon}</span>
              {item.label}
            </button>
          ))}
        </nav>

        <div className="vendor-sidebar-bottom">
          <div className="vendor-sidebar-user">
            <div className="vendor-avatar">{user.username.charAt(0).toUpperCase()}</div>
            <div>
              <strong>{user.username}</strong>
              <span>Vendor Account</span>
            </div>
          </div>

          <button
            type="button"
            className="vendor-sidebar-logout"
            onClick={handleLogout}
            disabled={loggingOut}
          >
            {loggingOut ? "Logging out..." : "↪ Log Out"}
          </button>
        </div>
      </aside>

      <main className="vendor-content">
        <header className="vendor-content-header">
          <div>
            <span>VENDOR PORTAL /</span>
            <strong>{pageTitles[section]}</strong>
          </div>
          <button
            type="button"
            className="vendor-refresh-button"
            onClick={() => loadDashboard()}
            disabled={loading}
          >
            ↻ Refresh data
          </button>
        </header>

        <div className="vendor-content-body">
          {error && <div className="vendor-error-message">{error}</div>}
          {pageRenderers[section]()}
        </div>

        <footer className="vendor-footer">
          <span>ShelfSpace Business Management</span>
          <span>Vendor Portal</span>
        </footer>
      </main>
    </div>
  );
}

function StatCard({ label, value, icon, note }) {
  return (
    <div className="vendor-stat-card">
      <div className="vendor-stat-top">
        <span>{label}</span>
        <span className="vendor-stat-icon">{icon}</span>
      </div>
      <h2>{value}</h2>
      {note && <p>{note}</p>}
    </div>
  );
}

function PanelHeading({ eyebrow, title, icon }) {
  return (
    <div className="vendor-panel-heading">
      <div>
        {eyebrow && <p className="vendor-eyebrow">{eyebrow}</p>}
        <h2>{title}</h2>
      </div>
      {icon && <span className="vendor-profile-icon">{icon}</span>}
    </div>
  );
}

function Detail({ label, value, badge = false }) {
  return (
    <div className="vendor-detail-row">
      <span>{label}</span>
      {badge ? (
        <span className={statusClass(value)}>{display(value)}</span>
      ) : (
        <strong>{display(value)}</strong>
      )}
    </div>
  );
}

function SectionIntro({ title, subtitle }) {
  return (
    <div className="vendor-section-intro">
      <p className="vendor-eyebrow">SHELFSPACE VENDOR PORTAL</p>
      <h1>{title}</h1>
      <p>{subtitle}</p>
    </div>
  );
}

function EmptyState({ message }) {
  return <div className="vendor-empty-state">{message}</div>;
}

function Status({ value }) {
  return <span className={statusClass(value)}>{display(value)}</span>;
}

export default VendorDashboard;
