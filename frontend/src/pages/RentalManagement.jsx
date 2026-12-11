
import { Fragment, useEffect, useState } from 'react'

function getCookie(name) {
  const cookies = document.cookie.split(';')

  for (const cookie of cookies) {
    const trimmedCookie = cookie.trim()

    if (trimmedCookie.startsWith(`${name}=`)) {
      return decodeURIComponent(
        trimmedCookie.substring(name.length + 1)
      )
    }
  }

  return ''
}

function RentalManagement() {
  const [invoices, setInvoices] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [period, setPeriod] = useState('2027-01')
  const [generating, setGenerating] = useState(false)
  const [message, setMessage] = useState('')
  const [expandedInvoiceId, setExpandedInvoiceId] = useState(null)

  // Payment form states
  const [showPaymentForm, setShowPaymentForm] = useState(false)
  const [selectedInvoice, setSelectedInvoice] = useState(null)
  const [paymentAmount, setPaymentAmount] = useState('')
  const [paymentMethod, setPaymentMethod] = useState('MPESA')
  const [transactionReference, setTransactionReference] = useState('')
  const [paymentDate, setPaymentDate] = useState(
    new Date().toISOString().split('T')[0]
  )
  const [paymentNotes, setPaymentNotes] = useState('')
  const [savingPayment, setSavingPayment] = useState(false)

  // Fetch rental invoices
  const fetchInvoices = async () => {
    try {
      const response = await fetch(
        'http://localhost:8000/api/rentals/invoices/',
        {
          credentials: 'include'
        }
      )

      if (!response.ok) {
        throw new Error('Unable to load rental invoices.')
      }

      const data = await response.json()
      setInvoices(data)
      setError('')
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  // Generate monthly rental invoices
  const handleGenerateInvoices = async (e) => {
    e.preventDefault()

    setGenerating(true)
    setMessage('')
    setError('')

    try {
      await fetch('http://localhost:8000/api/csrf/', {
        credentials: 'include'
      })

      const csrfToken = getCookie('csrftoken')

      if (!csrfToken) {
        throw new Error(
          'CSRF token not found. Please refresh the page.'
        )
      }

      const [year, month] = period.split('-').map(Number)

      const periodStart = `${period}-01`

      const lastDay = new Date(year, month, 0).getDate()

      const periodEnd = `${period}-${String(lastDay).padStart(2, '0')}`

      const response = await fetch(
        'http://localhost:8000/api/rentals/invoices/generate/',
        {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            'X-CSRFToken': csrfToken
          },
          body: JSON.stringify({
            period_start: periodStart,
            period_end: periodEnd
          })
        }
      )

      const data = await response.json()

      if (!response.ok) {
        throw new Error(
          data.error ||
          data.detail ||
          'Invoice generation failed.'
        )
      }

      setMessage(
        `Invoice generation completed. ${data.created_count} new invoices created.`
      )

      await fetchInvoices()
    } catch (err) {
      setError(err.message)
    } finally {
      setGenerating(false)
    }
  }

  // Record rental payment
  const handleRecordPayment = async (e) => {
    e.preventDefault()

    if (!selectedInvoice) {
      setError('Please select an invoice.')
      return
    }

    setSavingPayment(true)
    setError('')
    setMessage('')

    try {
      await fetch('http://localhost:8000/api/csrf/', {
        credentials: 'include'
      })

      const csrfToken = getCookie('csrftoken')

      if (!csrfToken) {
        throw new Error(
          'CSRF token not found. Please refresh the page.'
        )
      }

      const response = await fetch(
        'http://localhost:8000/api/rentals/payments/',
        {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            'X-CSRFToken': csrfToken
          },
          body: JSON.stringify({
            invoice: selectedInvoice.id,
            amount: paymentAmount,
            payment_method: paymentMethod,
            transaction_reference: transactionReference,
            payment_date: paymentDate,
            notes: paymentNotes
          })
        }
      )

      const data = await response.json()

      if (!response.ok) {
        throw new Error(
          data.amount?.[0] ||
          data.invoice?.[0] ||
          data.detail ||
          'Unable to record rental payment.'
        )
      }

      setMessage('Rental payment recorded successfully.')

      setShowPaymentForm(false)
      setSelectedInvoice(null)
      setPaymentAmount('')
      setPaymentMethod('MPESA')
      setTransactionReference('')
      setPaymentDate(new Date().toISOString().split('T')[0])
      setPaymentNotes('')

      await fetchInvoices()
    } catch (err) {
      setError(err.message)
    } finally {
      setSavingPayment(false)
    }
  }

  // Open payment form for a selected invoice
  const openPaymentForm = (invoice) => {
    setSelectedInvoice(invoice)
    setPaymentAmount('')
    setPaymentMethod('MPESA')
    setTransactionReference('')
    setPaymentDate(new Date().toISOString().split('T')[0])
    setPaymentNotes('')
    setShowPaymentForm(true)
    setError('')
    setMessage('')
  }

  // Close and reset payment form
  const closePaymentForm = () => {
    setShowPaymentForm(false)
    setSelectedInvoice(null)
    setPaymentAmount('')
    setPaymentMethod('MPESA')
    setTransactionReference('')
    setPaymentDate(new Date().toISOString().split('T')[0])
    setPaymentNotes('')
  }

  useEffect(() => {
    fetchInvoices()
  }, [])

  // Dashboard calculations
  const totalInvoiced = invoices.reduce(
    (total, invoice) =>
      total + Number(invoice.total_amount),
    0
  )

  const totalCollected = invoices.reduce(
    (total, invoice) =>
      total + Number(invoice.amount_paid),
    0
  )

  const totalOutstanding = invoices.reduce(
    (total, invoice) =>
      total + Number(invoice.balance),
    0
  )

  return (
    <div className="page-container">

      {/* Page Header */}
      <div className="page-header">
        <div>
          <h1>Rental Management</h1>
          <p>
            Manage vendor shelf rentals, invoices and payments.
          </p>
        </div>
      </div>

      {/* Invoice Generation */}
      <div className="content-card rental-generation-card">

        <div>
          <h2>Generate Monthly Invoices</h2>
          <p>
            Create rental invoices for all eligible vendors.
          </p>
        </div>

        <form
          onSubmit={handleGenerateInvoices}
          className="rental-generation-form"
        >
          <div className="form-group">
            <label htmlFor="rental-period">
              Billing Month
            </label>

            <input
              id="rental-period"
              type="month"
              value={period}
              onChange={(e) => setPeriod(e.target.value)}
              required
            />
          </div>

          <button
            type="submit"
            className="primary-button"
            disabled={generating}
          >
            {generating
              ? 'Generating...'
              : 'Generate Invoices'}
          </button>
        </form>
      </div>

      {/* Feedback Messages */}
      {message && (
        <p className="success-message">{message}</p>
      )}

      {error && (
        <p className="error-message">{error}</p>
      )}

      {loading && (
        <p>Loading rental invoices...</p>
      )}

      {!loading && (
        <>
          {/* Rental Statistics */}
          <div className="stats-grid">

            <div className="stat-card">
              <span>Total Invoiced</span>
              <h3>
                KSh {totalInvoiced.toLocaleString()}
              </h3>
            </div>

            <div className="stat-card">
              <span>Total Collected</span>
              <h3>
                KSh {totalCollected.toLocaleString()}
              </h3>
            </div>

            <div className="stat-card">
              <span>Outstanding</span>
              <h3>
                KSh {totalOutstanding.toLocaleString()}
              </h3>
            </div>

            <div className="stat-card">
              <span>Total Invoices</span>
              <h3>{invoices.length}</h3>
            </div>

          </div>

          {/* Record Payment Form */}
          {showPaymentForm && selectedInvoice && (
            <div className="content-card rental-payment-form-card">

              <h2>Record Rental Payment</h2>

              <p>
                Vendor:{' '}
                <strong>
                  {selectedInvoice.vendor_name}
                </strong>
              </p>

              <p>
                Outstanding Balance:{' '}
                <strong>
                  KSh {Number(
                    selectedInvoice.balance
                  ).toLocaleString()}
                </strong>
              </p>

              <form onSubmit={handleRecordPayment}>

                <div className="form-group">
                  <label htmlFor="payment-amount">
                    Amount Received (KSh)
                  </label>

                  <input
                    id="payment-amount"
                    type="number"
                    min="0.01"
                    step="0.01"
                    max={selectedInvoice.balance}
                    value={paymentAmount}
                    onChange={(e) =>
                      setPaymentAmount(e.target.value)
                    }
                    placeholder="Enter amount received"
                    required
                  />
                </div>

                <div className="form-group">
                  <label htmlFor="payment-method">
                    Payment Method
                  </label>

                  <select
                    id="payment-method"
                    value={paymentMethod}
                    onChange={(e) =>
                      setPaymentMethod(e.target.value)
                    }
                    required
                  >
                    <option value="MPESA">M-Pesa</option>
                    <option value="CASH">Cash</option>
                    <option value="BANK">Bank Transfer</option>
                    <option value="OTHER">Other</option>
                  </select>
                </div>

                <div className="form-group">
                  <label htmlFor="transaction-reference">
                    Transaction Reference
                  </label>

                  <input
                    id="transaction-reference"
                    type="text"
                    value={transactionReference}
                    onChange={(e) =>
                      setTransactionReference(e.target.value)
                    }
                    placeholder="e.g. QWE123456"
                  />
                </div>

                <div className="form-group">
                  <label htmlFor="payment-date">
                    Payment Date
                  </label>

                  <input
                    id="payment-date"
                    type="date"
                    value={paymentDate}
                    onChange={(e) =>
                      setPaymentDate(e.target.value)
                    }
                    required
                  />
                </div>

                <div className="form-group">
                  <label htmlFor="payment-notes">
                    Notes
                  </label>

                  <textarea
                    id="payment-notes"
                    value={paymentNotes}
                    onChange={(e) =>
                      setPaymentNotes(e.target.value)
                    }
                    placeholder="Additional payment details..."
                    rows="3"
                  />
                </div>

                <div className="rental-payment-actions">

                  <button
                    type="submit"
                    className="primary-button"
                    disabled={savingPayment}
                  >
                    {savingPayment
                      ? 'Saving Payment...'
                      : 'Record Payment'}
                  </button>

                  <button
                    type="button"
                    className="secondary-button"
                    onClick={closePaymentForm}
                    disabled={savingPayment}
                  >
                    Cancel
                  </button>

                </div>
              </form>
            </div>
          )}

          {/* Rental Invoices Table */}
          <div className="content-card">

            <h2>Rental Invoices</h2>

            <div className="table-container">

              <table>
                <thead>
                  <tr>
                    <th>Vendor</th>
                    <th>Period</th>
                    <th>Shelves</th>
                    <th>Total</th>
                    <th>Paid</th>
                    <th>Balance</th>
                    <th>Due Date</th>
                    <th>Status</th>
                    <th>Payments</th>
                  </tr>
                </thead>

                <tbody>
                  {invoices.map((invoice) => (
                    <Fragment key={invoice.id}>

                      <tr>
                        <td>{invoice.vendor_name}</td>

                        <td>
                          {invoice.period_start.substring(0, 7)}
                        </td>

                        <td>{invoice.shelf_count}</td>

                        <td>
                          KSh {Number(
                            invoice.total_amount
                          ).toLocaleString()}
                        </td>

                        <td>
                          KSh {Number(
                            invoice.amount_paid
                          ).toLocaleString()}
                        </td>

                        <td>
                          KSh {Number(
                            invoice.balance
                          ).toLocaleString()}
                        </td>

                        <td>{invoice.due_date}</td>

                        <td>
                          <span
                            className={`status-badge ${
                              invoice.status.toLowerCase()
                            }`}
                          >
                            {invoice.status}
                          </span>
                        </td>

                        {/* Invoice Action Buttons */}
                        <td className="invoice-actions-cell">

                          <div className="invoice-actions">

                            <button
                              type="button"
                              className="view-payments-button"
                              onClick={() =>
                                setExpandedInvoiceId(
                                  expandedInvoiceId === invoice.id
                                    ? null
                                    : invoice.id
                                )
                              }
                            >
                              {expandedInvoiceId === invoice.id
                                ? 'Hide Payments'
                                : 'View Payments'}
                            </button>

                            {Number(invoice.balance) > 0 && (
                              <button
                                type="button"
                                className="record-payment-button"
                                onClick={() =>
                                  openPaymentForm(invoice)
                                }
                              >
                                Record Payment
                              </button>
                            )}

                          </div>
                        </td>
                      </tr>

                      {/* Expanded Payment History */}
                      {expandedInvoiceId === invoice.id && (
                        <tr>
                          <td colSpan="9">

                            <div className="payment-history">

                              <h3>
                                Payment History — {invoice.vendor_name}
                              </h3>

                              {invoice.payments &&
                              invoice.payments.length > 0 ? (

                                <div className="table-container">
                                  <table>
                                    <thead>
                                      <tr>
                                        <th>Amount</th>
                                        <th>Method</th>
                                        <th>Transaction Reference</th>
                                        <th>Payment Date</th>
                                        <th>Received By</th>
                                      </tr>
                                    </thead>

                                    <tbody>
                                      {invoice.payments.map((payment) => (
                                        <tr key={payment.id}>
                                          <td>
                                            KSh {Number(
                                              payment.amount
                                            ).toLocaleString()}
                                          </td>

                                          <td>
                                            {payment.payment_method}
                                          </td>

                                          <td>
                                            {payment.transaction_reference || '—'}
                                          </td>

                                          <td>
                                            {payment.payment_date}
                                          </td>

                                          <td>
                                            {payment.received_by_username || '—'}
                                          </td>
                                        </tr>
                                      ))}
                                    </tbody>
                                  </table>
                                </div>

                              ) : (
                                <p>
                                  No payments have been recorded
                                  for this invoice.
                                </p>
                              )}

                            </div>
                          </td>
                        </tr>
                      )}

                    </Fragment>
                  ))}

                  {invoices.length === 0 && (
                    <tr>
                      <td colSpan="9">
                        No rental invoices found.
                      </td>
                    </tr>
                  )}

                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  )
}

export default RentalManagement
