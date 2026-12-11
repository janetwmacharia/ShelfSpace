import { useCallback, useEffect, useMemo, useState } from 'react'

const BASE_URL = 'http://localhost:8000'

function getList(payload) {
  if (Array.isArray(payload)) return payload
  if (Array.isArray(payload?.results)) return payload.results
  return []
}

function money(value) {
  const amount = Number(value || 0)
  return `KSh ${amount.toLocaleString('en-KE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

function dateTime(value) {
  if (!value) return '—'
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return value
  return parsed.toLocaleString('en-KE', {
    day: '2-digit', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit',
  })
}

function statusLabel(status) {
  const labels = {
    PENDING: 'Pending confirmation',
    CONFIRMED: 'Confirmed',
    REJECTED: 'Rejected',
    SUCCESS: 'Successful',
    FAILED: 'Failed',
    INITIATED: 'Initiated',
  }
  return labels[status] || status || 'Unknown'
}

function statusStyle(status) {
  if (['CONFIRMED', 'SUCCESS'].includes(status)) return { background: '#e7f6ed', color: '#187443' }
  if (['REJECTED', 'FAILED'].includes(status)) return { background: '#fdecec', color: '#a52b2b' }
  return { background: '#fff4dc', color: '#93610b' }
}

export default function Payments() {
  const [rentalPayments, setRentalPayments] = useState([])
  const [orderPayments, setOrderPayments] = useState([])
  const [invoices, setInvoices] = useState([])
  const [activeType, setActiveType] = useState('ALL')
  const [statusFilter, setStatusFilter] = useState('ALL')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [lastUpdated, setLastUpdated] = useState(null)

  const loadPayments = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const endpoints = [
        `${BASE_URL}/api/rentals/payments/`,
        `${BASE_URL}/api/fulfillment/payments/`,
        `${BASE_URL}/api/rentals/invoices/`,
      ]
      const responses = await Promise.all(endpoints.map((url) =>
        fetch(url, {
          method: 'GET',
          credentials: 'include',
          headers: { Accept: 'application/json' },
        })
      ))

      const failed = responses.find((response) => !response.ok)
      if (failed) {
        if (failed.status === 401 || failed.status === 403) {
          throw new Error('Your session may have expired, or your account does not have permission to view these payment records. Please log in again.')
        }
        throw new Error(`Unable to load payment records (error ${failed.status}).`)
      }

      const [rentalsData, ordersData, invoicesData] = await Promise.all(
        responses.map((response) => response.json())
      )
      setRentalPayments(getList(rentalsData))
      setOrderPayments(getList(ordersData))
      setInvoices(getList(invoicesData))
      setLastUpdated(new Date())
    } catch (err) {
      setError(err.message || 'Something went wrong while loading payments.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    loadPayments()
  }, [loadPayments])

  const invoiceById = useMemo(() => {
    return new Map(invoices.map((invoice) => [String(invoice.id), invoice]))
  }, [invoices])

  const rows = useMemo(() => {
    const rentals = rentalPayments.map((payment) => {
      const invoice = invoiceById.get(String(payment.invoice)) || {}
      return {
        key: `rental-${payment.id}`,
        type: 'Rental',
        reference: `Invoice #${payment.invoice ?? '—'}`,
        party: invoice.vendor_name || invoice.vendor || 'Vendor rental',
        amount: payment.amount,
        method: payment.payment_method,
        source: payment.payment_source || '—',
        status: payment.status,
        transaction: payment.transaction_reference,
        collectedBy: payment.received_by_username || '—',
        date: payment.created_at || payment.payment_date,
      }
    })
    const orders = orderPayments.map((payment) => ({
      key: `order-${payment.id}`,
      type: 'Order',
      reference: payment.order_reference || `Order payment #${payment.id}`,
      party: payment.customer_name || payment.vendor_name || 'Customer order',
      amount: payment.amount,
      method: payment.payment_method,
      source: payment.payment_source || '—',
      status: payment.status,
      transaction: payment.transaction_reference,
      collectedBy: payment.recorded_by_username || payment.collected_by_party || '—',
      date: payment.recorded_at || payment.created_at,
    }))
    return [...rentals, ...orders].sort((a, b) => {
      const aDate = new Date(a.date || 0).getTime()
      const bDate = new Date(b.date || 0).getTime()
      return bDate - aDate
    })
  }, [rentalPayments, orderPayments, invoiceById])

  const filteredRows = rows.filter((row) => {
    const matchesType = activeType === 'ALL' || row.type.toUpperCase() === activeType
    const matchesStatus = statusFilter === 'ALL' || row.status === statusFilter
    return matchesType && matchesStatus
  })

  const confirmedTotal = rows
    .filter((row) => ['CONFIRMED', 'SUCCESS'].includes(row.status))
    .reduce((sum, row) => sum + Number(row.amount || 0), 0)
  const pendingCount = rows.filter((row) => row.status === 'PENDING' || row.status === 'INITIATED').length
  const rejectedCount = rows.filter((row) => row.status === 'REJECTED' || row.status === 'FAILED').length

  return (
    <div className="payments-page" style={{ display: 'grid', gap: 20 }}>
      <style>{`
        .payments-page .payment-stat-grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(180px,1fr)); gap:14px; }
        .payments-page .payment-stat { background:#fff; border:1px solid #e8e8e8; border-radius:14px; padding:18px; }
        .payments-page .payment-stat span { display:block; color:#65727c; font-size:13px; margin-bottom:9px; }
        .payments-page .payment-stat strong { color:#234e63; font-size:22px; }
        .payments-page .payment-panel { background:#fff; border:1px solid #e8e8e8; border-radius:14px; padding:20px; min-width:0; }
        .payments-page .payment-toolbar { display:flex; justify-content:space-between; align-items:center; gap:12px; flex-wrap:wrap; margin:16px 0; }
        .payments-page .payment-tabs { display:flex; gap:8px; flex-wrap:wrap; }
        .payments-page .payment-tabs button, .payments-page .payment-refresh { border:1px solid #d8e0e4; border-radius:8px; padding:9px 13px; background:#fff; color:#294e60; cursor:pointer; }
        .payments-page .payment-tabs button.active { background:#244f65; color:#fff; border-color:#244f65; }
        .payments-page .payment-filter { border:1px solid #d8e0e4; border-radius:8px; padding:9px 12px; color:#294e60; background:#fff; }
        .payments-page .payment-table-wrap { width:100%; overflow-x:auto; }
        .payments-page table { width:100%; border-collapse:collapse; min-width:900px; }
        .payments-page th { text-align:left; color:#63727b; font-size:11px; letter-spacing:.05em; text-transform:uppercase; padding:13px 10px; border-bottom:1px solid #e8ecee; white-space:nowrap; }
        .payments-page td { padding:14px 10px; border-bottom:1px solid #eef1f2; color:#354b57; font-size:13px; white-space:nowrap; }
        .payments-page .payment-status { display:inline-block; border-radius:20px; padding:5px 9px; font-size:11px; font-weight:700; }
        .payments-page .payment-muted { color:#71808a; font-size:13px; }
        @media (max-width:600px) { .payments-page .payment-panel { padding:14px; } }
      `}</style>

      <div className="payment-stat-grid">
        <div className="payment-stat"><span>Total payment records</span><strong>{rows.length}</strong></div>
        <div className="payment-stat"><span>Confirmed collections</span><strong>{money(confirmedTotal)}</strong></div>
        <div className="payment-stat"><span>Awaiting confirmation</span><strong>{pendingCount}</strong></div>
        <div className="payment-stat"><span>Rejected / failed</span><strong>{rejectedCount}</strong></div>
      </div>

      <section className="payment-panel">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <div>
            <h2 style={{ margin: 0, color: '#244f65' }}>Payment Records</h2>
            <p className="payment-muted" style={{ margin: '6px 0 0' }}>Rental payments and customer order collections recorded in ShelfSpace.</p>
          </div>
          <button className="payment-refresh" onClick={loadPayments} disabled={loading}>
            {loading ? 'Refreshing…' : '↻ Refresh'}
          </button>
        </div>

        {lastUpdated && <p className="payment-muted" style={{ margin: '12px 0 0' }}>Last updated: {dateTime(lastUpdated.toISOString())}</p>}
        {error && <div role="alert" style={{ marginTop: 14, padding: 12, borderRadius: 8, background: '#fdecec', color: '#a52b2b' }}>{error}</div>}

        <div className="payment-toolbar">
          <div className="payment-tabs" aria-label="Payment type filter">
            {[['ALL', 'All payments'], ['RENTAL', 'Rental payments'], ['ORDER', 'Order collections']].map(([value, label]) => (
              <button key={value} type="button" className={activeType === value ? 'active' : ''} onClick={() => setActiveType(value)}>{label}</button>
            ))}
          </div>
          <select className="payment-filter" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} aria-label="Filter by payment status">
            <option value="ALL">All statuses</option>
            <option value="PENDING">Pending</option>
            <option value="CONFIRMED">Confirmed</option>
            <option value="REJECTED">Rejected</option>
            <option value="SUCCESS">Successful</option>
            <option value="FAILED">Failed</option>
            <option value="INITIATED">Initiated</option>
          </select>
        </div>

        {loading ? (
          <p className="payment-muted">Loading payment records…</p>
        ) : !error && filteredRows.length === 0 ? (
          <div style={{ padding: '32px 12px', textAlign: 'center' }}>
            <div style={{ fontSize: 28, marginBottom: 8 }}>▤</div>
            <strong style={{ color: '#244f65' }}>No payment records found</strong>
            <p className="payment-muted" style={{ marginBottom: 0 }}>Payments will appear here when rental or customer order payments are recorded.</p>
          </div>
        ) : (
          <div className="payment-table-wrap">
            <table>
              <thead>
                <tr><th>Type</th><th>Reference</th><th>Vendor / customer</th><th>Amount</th><th>Method</th><th>Status</th><th>M-Pesa reference</th><th>Recorded by</th><th>Date</th></tr>
              </thead>
              <tbody>
                {filteredRows.map((row) => (
                  <tr key={row.key}>
                    <td>{row.type}</td>
                    <td style={{ fontWeight: 700, color: '#244f65' }}>{row.reference}</td>
                    <td>{row.party || '—'}</td>
                    <td>{money(row.amount)}</td>
                    <td>{row.method || '—'}</td>
                    <td><span className="payment-status" style={statusStyle(row.status)}>{statusLabel(row.status)}</span></td>
                    <td>{row.transaction || '—'}</td>
                    <td>{row.collectedBy || '—'}</td>
                    <td>{dateTime(row.date)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <p className="payment-muted" style={{ margin: 0 }}>Payment status is read from the backend. M-Pesa payments are not marked successful until the Daraja callback confirms them.</p>
    </div>
  )
}
