import { useCallback, useEffect, useMemo, useState } from 'react'

const BASE_URL = 'http://localhost:8000'

async function fetchList(path) {
  const response = await fetch(`${BASE_URL}${path}`, {
    method: 'GET',
    credentials: 'include',
    headers: { Accept: 'application/json' },
  })

  if (!response.ok) throw new Error(`${path} returned ${response.status}`)

  const payload = await response.json()
  if (Array.isArray(payload)) return payload
  if (Array.isArray(payload?.results)) return payload.results
  if (Array.isArray(payload?.data)) return payload.data
  return []
}

function numberValue(value) {
  const parsed = Number(value ?? 0)
  return Number.isFinite(parsed) ? parsed : 0
}

function money(value) {
  return `KSh ${numberValue(value).toLocaleString('en-KE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`
}

function firstValue(object, keys, fallback = 0) {
  for (const key of keys) {
    if (object?.[key] !== undefined && object?.[key] !== null) return object[key]
  }
  return fallback
}

function countByStatus(items, acceptedStatuses) {
  return items.filter((item) =>
    acceptedStatuses.includes(String(item.status ?? '').toUpperCase())
  ).length
}

function ReportCard({ label, value, detail }) {
  return (
    <article className="stat-card">
      <div className="stat-top"><span>{label}</span></div>
      <h3>{value}</h3>
      <p>{detail}</p>
    </article>
  )
}

function ReportTable({ title, description, headers, rows, emptyMessage }) {
  return (
    <section className="panel" style={{ minWidth: 0 }}>
      <div className="panel-heading">
        <div>
          <h3>{title}</h3>
          <p>{description}</p>
        </div>
      </div>
      <div className="table-wrapper">
        <table>
          <thead>
            <tr>{headers.map((header) => <th key={header}>{header}</th>)}</tr>
          </thead>
          <tbody>
            {rows.length ? rows.map((row, index) => (
              <tr key={row.id ?? row.reference ?? index}>
                {row.cells.map((cell, cellIndex) => <td key={cellIndex}>{cell}</td>)}
              </tr>
            )) : (
              <tr><td colSpan={headers.length}>{emptyMessage}</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  )
}

export default function Reports() {
  const [data, setData] = useState({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [lastUpdated, setLastUpdated] = useState(null)

  const loadReports = useCallback(async () => {
    setLoading(true)
    setError('')
    const endpoints = {
      vendors: '/api/inventory/vendors/',
      shelves: '/api/inventory/shelves/',
      allocations: '/api/inventory/shelf-allocations/',
      products: '/api/inventory/products/',
      stockMovements: '/api/inventory/stock-movements/',
      stockIntakes: '/api/inventory/stock-intakes/',
      orders: '/api/fulfillment/orders/',
      assignments: '/api/fulfillment/rider-assignments/',
      pickups: '/api/fulfillment/pickups/',
      couriers: '/api/fulfillment/courier-dispatches/',
      orderPayments: '/api/fulfillment/payments/',
      invoices: '/api/rentals/invoices/',
      rentalPayments: '/api/rentals/payments/',
      finance: '/api/finance/summary/',
    }

    const results = await Promise.allSettled(
      Object.entries(endpoints).map(async ([key, path]) => {
        const response = await fetch(`${BASE_URL}${path}`, {
          credentials: 'include',
          headers: { Accept: 'application/json' },
        })
        if (!response.ok) throw new Error(`${path} returned ${response.status}`)
        const payload = await response.json()
        if (key === 'finance') return [key, payload]
        if (Array.isArray(payload)) return [key, payload]
        if (Array.isArray(payload?.results)) return [key, payload.results]
        if (Array.isArray(payload?.data)) return [key, payload.data]
        return [key, []]
      })
    )

    const nextData = {}
    const failed = []
    results.forEach((result, index) => {
      if (result.status === 'fulfilled') {
        const [key, value] = result.value
        nextData[key] = value
      } else {
        failed.push(Object.keys(endpoints)[index])
      }
    })

    setData(nextData)
    setLastUpdated(new Date())
    if (failed.length) {
      setError(`Some report sections could not be loaded: ${failed.join(', ')}. Check that the relevant API endpoints are available to your account.`)
    }
    setLoading(false)
  }, [])

  useEffect(() => {
    loadReports()
  }, [loadReports])

  const summary = useMemo(() => {
    const orders = data.orders ?? []
    const products = data.products ?? []
    const shelves = data.shelves ?? []
    const allocations = data.allocations ?? []
    const invoices = data.invoices ?? []
    const rentalPayments = data.rentalPayments ?? []
    const orderPayments = data.orderPayments ?? []
    const assignments = data.assignments ?? []
    const pickups = data.pickups ?? []
    const couriers = data.couriers ?? []
    const stockIntakes = data.stockIntakes ?? []

    const activeAllocations = allocations.filter((allocation) => allocation.allocation_end_date == null)
    const confirmedRental = rentalPayments
      .filter((p) => String(p.status).toUpperCase() === 'CONFIRMED')
      .reduce((sum, p) => sum + numberValue(p.amount), 0)
    const confirmedOrders = orderPayments
      .filter((p) => String(p.status).toUpperCase() === 'CONFIRMED')
      .reduce((sum, p) => sum + numberValue(p.amount), 0)
    const outstandingRent = invoices.reduce((sum, invoice) =>
      sum + numberValue(firstValue(invoice, ['balance', 'outstanding_balance'], 0)), 0)
    const stockUnits = products.reduce((sum, product) =>
      sum + numberValue(product.quantity), 0)
    const lowStock = products.filter((product) =>
      numberValue(product.quantity) <= numberValue(product.low_stock_threshold ?? 5)
    ).length

    return {
      vendors: (data.vendors ?? []).length,
      shelves: shelves.length,
      occupiedShelves: activeAllocations.length,
      products: products.length,
      stockUnits,
      lowStock,
      orders: orders.length,
      pendingOrders: countByStatus(orders, ['SUBMITTED', 'PENDING', 'PLACED', 'PROCESSING']),
      completedOrders: countByStatus(orders, ['COMPLETED']),
      confirmedRental,
      confirmedOrders,
      outstandingRent,
      rentalPayments: rentalPayments.length,
      orderPayments: orderPayments.length,
      pendingRental: countByStatus(rentalPayments, ['PENDING']),
      pendingOrderPayments: countByStatus(orderPayments, ['PENDING']),
      assignments: assignments.length,
      pickups: pickups.length,
      couriers: couriers.length,
      stockIntakes: stockIntakes.length,
    }
  }, [data])

  const vendorNames = useMemo(() => {
    const map = new Map()
    ;(data.vendors ?? []).forEach((vendor) => {
      map.set(String(vendor.id), vendor.business_name)
    })
    return map
  }, [data.vendors])

  const recentOrders = (data.orders ?? []).slice(0, 8).map((order) => ({
    id: order.id,
    reference: order.order_reference,
    cells: [
      order.order_reference ?? `#${order.id}`,
      order.customer_name ?? '—',
      order.vendor_name ?? vendorNames.get(String(order.vendor)) ?? '—',
      order.fulfillment_method ?? '—',
      order.status ?? '—',
      money(order.order_total),
    ],
  }))

  const recentInvoices = (data.invoices ?? []).slice(0, 8).map((invoice) => ({
    id: invoice.id,
    cells: [
      firstValue(invoice, ['invoice_number', 'reference'], `Invoice #${invoice.id}`),
      invoice.vendor_name ?? (typeof invoice.vendor === 'object' ? invoice.vendor.business_name : '—'),
      money(firstValue(invoice, ['total_amount', 'amount'], 0)),
      money(firstValue(invoice, ['amount_paid'], 0)),
      money(firstValue(invoice, ['balance', 'outstanding_balance'], 0)),
      invoice.status ?? '—',
    ],
  }))

  const recentProducts = (data.products ?? []).slice(0, 8).map((product) => ({
    id: product.id,
    cells: [
      product.name ?? '—',
      vendorNames.get(String(product.vendor)) ?? '—',
      product.sku ?? '—',
      numberValue(product.quantity).toLocaleString(),
      money(product.selling_price),
    ],
  }))

  return (
    <div className="reports-page" style={{ display: 'grid', gap: '22px' }}>
      <div className="page-intro">
        <div>
          <h2>Business Reports</h2>
          <p>Operational summaries generated from ShelfSpace records.</p>
          {lastUpdated && <small>Last updated: {lastUpdated.toLocaleString()}</small>}
        </div>
        <button className="primary-button" onClick={loadReports} disabled={loading}>
          {loading ? 'Refreshing...' : '↻ Refresh Reports'}
        </button>
      </div>

      {error && <div className="panel" role="alert" style={{ color: '#9a3412' }}>{error}</div>}
      {loading && <p>Loading reports from your database...</p>}

      {!loading && (
        <>
          <section>
            <h3>Business Overview</h3>
            <div className="stats-grid">
              <ReportCard label="Registered Vendors" value={summary.vendors} detail="Vendor records" />
              <ReportCard label="Shelves" value={summary.shelves} detail={`${summary.occupiedShelves} occupied (active allocations)`} />
              <ReportCard label="Products" value={summary.products} detail={`${summary.stockUnits.toLocaleString()} stock units`} />
              <ReportCard label="Low-stock Products" value={summary.lowStock} detail="At or below each product's low-stock threshold" />
            </div>
          </section>

          <section>
            <h3>Orders & Fulfilment</h3>
            <div className="stats-grid">
              <ReportCard label="Total Orders" value={summary.orders} detail="All accessible orders" />
              <ReportCard label="Pending Orders" value={summary.pendingOrders} detail="Submitted or processing orders" />
              <ReportCard label="Completed Orders" value={summary.completedOrders} detail="Orders marked completed" />
              <ReportCard label="Fulfilment Records" value={summary.assignments + summary.pickups + summary.couriers} detail={`${summary.assignments} rider assignments · ${summary.pickups} pickups · ${summary.couriers} courier dispatches`} />
            </div>
          </section>

          <section>
            <h3>Rental & Collections</h3>
            <div className="stats-grid">
              <ReportCard label="Confirmed Rental Payments" value={money(summary.confirmedRental)} detail={`${summary.rentalPayments} rental payment records`} />
              <ReportCard label="Confirmed Order Collections" value={money(summary.confirmedOrders)} detail={`${summary.orderPayments} order payment records`} />
              <ReportCard label="Outstanding Rent" value={money(summary.outstandingRent)} detail="Sum of accessible invoice balances" />
              <ReportCard label="Pending Payments" value={summary.pendingRental + summary.pendingOrderPayments} detail={`${summary.pendingRental} rental · ${summary.pendingOrderPayments} order payments`} />
            </div>
          </section>

          <ReportTable
            title="Recent Orders"
            description="Latest orders visible to management."
            headers={['ORDER REF.', 'CUSTOMER', 'VENDOR', 'FULFILMENT', 'STATUS', 'TOTAL']}
            rows={recentOrders}
            emptyMessage="No order records available."
          />
          <ReportTable
            title="Rental Invoice Summary"
            description="Invoice totals, payments and outstanding balances."
            headers={['INVOICE', 'VENDOR', 'TOTAL', 'PAID', 'BALANCE', 'STATUS']}
            rows={recentInvoices}
            emptyMessage="No rental invoices available."
          />
          <ReportTable
            title="Inventory Snapshot"
            description={`${summary.stockIntakes} stock intake records are available.`}
            headers={['PRODUCT', 'VENDOR', 'SKU', 'QUANTITY', 'SELLING PRICE']}
            rows={recentProducts}
            emptyMessage="No product records available."
          />
        </>
      )}
    </div>
  )
}
