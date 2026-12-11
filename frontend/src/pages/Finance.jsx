
import { useEffect, useState } from 'react'
import './Finance.css'

const BASE_URL = 'http://localhost:8000'

const initialForm = {
  description: '',
  category: 'OTHER',
  amount: '',
  payment_method: 'MPESA',
  expense_date: new Date().toISOString().split('T')[0],
  payee: '',
  reference: '',
  notes: '',
}

function formatCurrency(value) {
  return `KSh ${Number(value || 0).toLocaleString('en-KE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`
}

function Finance() {
  const [summary, setSummary] = useState(null)
  const [expenses, setExpenses] = useState([])
  const [form, setForm] = useState(initialForm)

  const [startDate, setStartDate] = useState('')
  const [endDate, setEndDate] = useState('')
  const [selectedMonth, setSelectedMonth] = useState(
  new Date().toISOString().slice(0, 7)
)
  const [appliedDates, setAppliedDates] = useState({
    start_date: '',
    end_date: '',
  })

  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')

  const getCookie = (name) => {
    const cookies = document.cookie.split(';')

    for (const cookie of cookies) {
      const trimmed = cookie.trim()

      if (trimmed.startsWith(`${name}=`)) {
        return decodeURIComponent(
          trimmed.substring(name.length + 1)
        )
      }
    }

    return ''
  }

  const fetchFinanceData = async (dates = appliedDates) => {
    try {
      setLoading(true)
      setError('')

      const params = new URLSearchParams()

      if (dates.start_date) {
        params.append('start_date', dates.start_date)
      }

      if (dates.end_date) {
        params.append('end_date', dates.end_date)
      }

      const query = params.toString()
      const queryString = query ? `?${query}` : ''

      const [summaryResponse, expensesResponse] = await Promise.all([
        fetch(`${BASE_URL}/api/finance/summary/${queryString}`, {
          credentials: 'include',
          headers: { Accept: 'application/json' },
        }),

        fetch(`${BASE_URL}/api/finance/expenses/${queryString}`, {
          credentials: 'include',
          headers: { Accept: 'application/json' },
        }),
      ])

      if (!summaryResponse.ok || !expensesResponse.ok) {
        throw new Error('Unable to load finance information.')
      }

      const summaryData = await summaryResponse.json()
      const expensesData = await expensesResponse.json()

      setSummary(summaryData)

      setExpenses(
        Array.isArray(expensesData)
          ? expensesData
          : expensesData.results || []
      )
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchFinanceData()
  }, [])

  const handleChange = (event) => {
    const { name, value } = event.target

    setForm((previous) => ({
      ...previous,
      [name]: value,
    }))
  }

  const handleApplyFilters = async () => {
    if (startDate && endDate && startDate > endDate) {
      setError('Start date cannot be after end date.')
      return
    }

    const dates = {
      start_date: startDate,
      end_date: endDate,
    }

    setAppliedDates(dates)
    setSuccess('')
    await fetchFinanceData(dates)
  }

const handleMonthChange = async (monthValue) => {
  if (!monthValue) return

  const [year, month] = monthValue.split('-').map(Number)

  const firstDay = `${year}-${String(month).padStart(2, '0')}-01`

  const lastDay = new Date(year, month, 0).getDate()

  const lastDate = `${year}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`

  setSelectedMonth(monthValue)
  setStartDate(firstDay)
  setEndDate(lastDate)

  const dates = {
    start_date: firstDay,
    end_date: lastDate,
  }

  setAppliedDates(dates)
  setSuccess('')

  await fetchFinanceData(dates)
}

const navigateMonth = async (direction) => {
  const [year, month] = selectedMonth.split('-').map(Number)

  const date = new Date(year, month - 1 + direction, 1)

  const newMonth = `${date.getFullYear()}-${String(
    date.getMonth() + 1
  ).padStart(2, '0')}`

  await handleMonthChange(newMonth)
}

  const handleClearFilters = async () => {
    setStartDate('')
    setEndDate('')

    const dates = {
      start_date: '',
      end_date: '',
    }

    setAppliedDates(dates)
    setSuccess('')
    await fetchFinanceData(dates)
  }

  const handleSubmit = async (event) => {
    event.preventDefault()

    try {
      setSaving(true)
      setError('')
      setSuccess('')

      await fetch(`${BASE_URL}/api/csrf/`, {
        credentials: 'include',
      })

      const csrfToken = getCookie('csrftoken')

      if (!csrfToken) {
        throw new Error('Unable to obtain the security token.')
      }

      const response = await fetch(`${BASE_URL}/api/finance/expenses/`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-CSRFToken': csrfToken,
        },
        body: JSON.stringify({
          ...form,
          amount: Number(form.amount),
        }),
      })

      const data = await response.json()

      if (!response.ok) {
        const message = Object.entries(data)
          .map(([field, messages]) =>
            `${field}: ${Array.isArray(messages) ? messages.join(', ') : messages}`
          )
          .join(' | ')

        throw new Error(message || 'Unable to record expense.')
      }

      setForm(initialForm)
      setSuccess('Expense recorded successfully.')

      await fetchFinanceData(appliedDates)
    } catch (err) {
      setError(err.message)
    } finally {
      setSaving(false)
    }
  }
const monthlyTrend = summary?.monthly_trend || []

const maxMonthlyValue = Math.max(
  1,
  ...monthlyTrend.flatMap((item) => [
    Number(item.rental_income),
    Number(item.expenses),
  ])
)
  if (loading && !summary) {
    return (
      <div className="finance-page">
        <p className="finance-loading">
          Loading finance information...
        </p>
      </div>
    )
  }

  return (
    <div className="finance-page">

      {/* Page heading */}
      <div className="finance-intro">
        <div>
          <h2>Financial Overview</h2>
          <p>
            Monitor ShelfSpace rental income, expenses and customer
            order collections.
          </p>
        </div>

        <button
          className="finance-refresh-button"
          onClick={() => fetchFinanceData()}
          disabled={loading}
        >
          {loading ? 'Refreshing...' : '↻ Refresh Data'}
        </button>
      </div>

      {/* Date filters */}
      <section className="finance-section finance-filter-section">
        <div className="finance-section-heading">
          <div>
            <h3>Financial Report Filters</h3>
            <p>Select a period to view financial performance.</p>
          </div>
        </div>

        <div className="finance-filter-controls">

<div className="finance-month-selector">

  <button
    type="button"
    className="finance-month-nav"
    onClick={() => navigateMonth(-1)}
    disabled={loading}
    aria-label="Previous month"
  >
    ‹
  </button>

  <div className="finance-form-group">
    <label htmlFor="selected-month">Quick Monthly Report</label>
    <input
      id="selected-month"
      type="month"
      value={selectedMonth}
      onChange={(event) => handleMonthChange(event.target.value)}
      disabled={loading}
    />
  </div>

  <button
    type="button"
    className="finance-month-nav"
    onClick={() => navigateMonth(1)}
    disabled={loading}
    aria-label="Next month"
  >
    ›
  </button>

</div>

          <div className="finance-form-group">
            <label htmlFor="report-start-date">Start Date</label>
            <input
              id="report-start-date"
              type="date"
              value={startDate}
              onChange={(event) => setStartDate(event.target.value)}
            />
          </div>

          <div className="finance-form-group">
            <label htmlFor="report-end-date">End Date</label>
            <input
              id="report-end-date"
              type="date"
              value={endDate}
              min={startDate || undefined}
              onChange={(event) => setEndDate(event.target.value)}
            />
          </div>

          <button
            type="button"
            className="finance-submit-button"
            onClick={handleApplyFilters}
            disabled={loading}
          >
            Apply Filters
          </button>

          <button
            type="button"
            className="finance-clear-button"
            onClick={handleClearFilters}
            disabled={loading}
          >
            Clear Filters
          </button>

        </div>

        <p className="finance-filter-note">
          {appliedDates.start_date || appliedDates.end_date
            ? `Showing results for ${
                appliedDates.start_date || 'all previous dates'
              } to ${appliedDates.end_date || 'today and beyond'}.`
            : 'Showing all recorded financial activity.'}
        </p>
      </section>

      {/* Messages */}
      {error && (
        <div className="finance-message finance-error" role="alert">
          {error}
        </div>
      )}

      {success && (
        <div className="finance-message finance-success" role="status">
          {success}
        </div>
      )}

      {summary && (
        <>
          {/* Financial summary cards */}
          <div className="finance-stats-grid">

            <div className="finance-stat-card">
              <span>Confirmed Rental Income</span>
              <h3>{formatCurrency(summary.confirmed_rental_income)}</h3>
              <small>Confirmed rental payments</small>
            </div>

            <div className="finance-stat-card">
              <span>Business Expenses</span>
              <h3>{formatCurrency(summary.total_expenses)}</h3>
              <small>Recorded operating expenses</small>
            </div>

            <div className="finance-stat-card finance-highlight">
              <span>Net Operating Position</span>
              <h3>{formatCurrency(summary.net_operating_position)}</h3>
              <small>Rental income minus expenses</small>
            </div>

            <div className="finance-stat-card">
              <span>Outstanding Rental Balance</span>
              <h3>{formatCurrency(summary.outstanding_rental_balance)}</h3>
              <small>Current unpaid rental invoice balances</small>
            </div>

          </div>


{/* Monthly Income vs Expenses Chart */}
<section className="finance-section">
  <div className="finance-section-heading">
    <div>
      <h3>Monthly Income vs Expenses</h3>
      <p>Compare rental income with operating expenses.</p>
    </div>
  </div>

  {monthlyTrend.length > 0 ? (
    <>
      <div className="finance-chart-legend">
        <span>
          <i className="finance-legend-income" />
          Rental Income
        </span>
        <span>
          <i className="finance-legend-expenses" />
          Business Expenses
        </span>
      </div>

      <div className="finance-monthly-chart">
        {monthlyTrend.map((item) => {
          const income = Number(item.rental_income || 0)
          const expenses = Number(item.expenses || 0)

          const incomeHeight = (income / maxMonthlyValue) * 100
          const expenseHeight = (expenses / maxMonthlyValue) * 100

          return (
            <div
              className="finance-month-column"
              key={item.month}
            >
              <div className="finance-month-values">
                <span>{formatCurrency(income)}</span>
                <span>{formatCurrency(expenses)}</span>
              </div>

              <div className="finance-month-bars">
                <div
                  className="finance-month-bar finance-income-bar"
                  style={{ height: `${incomeHeight}%` }}
                  title={`Rental income: ${formatCurrency(income)}`}
                />

                <div
                  className="finance-month-bar finance-expense-bar"
                  style={{ height: `${expenseHeight}%` }}
                  title={`Expenses: ${formatCurrency(expenses)}`}
                />
              </div>

              <strong>{item.month}</strong>
            </div>
          )
        })}
      </div>
    </>
  ) : (
    <div className="finance-empty-state">
      <p>No monthly financial activity is available for this period.</p>
    </div>
  )}
</section>

          {/* Expense breakdown */}
          <section className="finance-section">
            <div className="finance-section-heading">
              <div>
                <h3>Expense Breakdown</h3>
                <p>
                  See how ShelfSpace spending is distributed across
                  expense categories.
                </p>
              </div>
            </div>

            {summary.expense_breakdown?.length > 0 ? (
              <div className="finance-breakdown-list">
                {summary.expense_breakdown.map((item) => {
                  const percentage =
                    Number(summary.total_expenses) > 0
                      ? (Number(item.total) /
                          Number(summary.total_expenses)) * 100
                      : 0

                  return (
                    <div
                      className="finance-breakdown-item"
                      key={item.category}
                    >
                      <div className="finance-breakdown-heading">
                        <strong>{item.category_label}</strong>
                        <span>{formatCurrency(item.total)}</span>
                      </div>

                      <div className="finance-progress-track">
                        <div
                          className="finance-progress-fill"
                          style={{
                            width: `${percentage}%`,
                          }}
                        />
                      </div>

                      <small>
                        {percentage.toFixed(1)}% of total expenses
                      </small>
                    </div>
                  )
                })}
              </div>
            ) : (
              <div className="finance-empty-state">
                <p>No expenses recorded in this period.</p>
              </div>
            )}
          </section>

          {/* Customer collections */}
          <section className="finance-section">
            <div className="finance-section-heading">
              <div>
                <h3>Customer Order Collections</h3>
                <p>
                  Money collected on behalf of vendors. These amounts
                  are not counted as ShelfSpace rental income.
                </p>
              </div>
            </div>

            <div className="finance-collections-grid">

              <div>
                <span>Confirmed Collections</span>
                <strong>
                  {formatCurrency(summary.confirmed_order_collections)}
                </strong>
              </div>

              <div>
                <span>Pending Collections</span>
                <strong>
                  {formatCurrency(summary.pending_order_collections)}
                </strong>
              </div>

              <div>
                <span>Outstanding Order Balances</span>
                <strong>
                  {formatCurrency(summary.outstanding_order_balances)}
                </strong>
              </div>

            </div>
          </section>

          {/* Rental payment status */}
          <section className="finance-section">
            <div className="finance-section-heading">
              <div>
                <h3>Rental Payment Status</h3>
                <p>Track rental payments awaiting verification.</p>
              </div>
            </div>

            <div className="finance-pending-card">
              <span>Pending Rental Payments</span>
              <strong>
                {formatCurrency(summary.pending_rental_payments)}
              </strong>
            </div>
          </section>
        </>
      )}


<div className="finance-report-actions">
  <button
    type="button"
    className="finance-print-button"
    onClick={() => window.print()}
  >
    🖨 Print / Save as PDF
  </button>
</div>

{/* Printable Monthly Financial Statement */}
<section className="finance-print-report">

  <div className="finance-report-header">
    <h1>ShelfSpace</h1>
    <h2>Monthly Financial Statement</h2>
    <p>Business Management Report</p>
  </div>

  <div className="finance-report-period">
    <p>
      <strong>Reporting Period:</strong>{' '}
      {appliedDates.start_date || 'All recorded dates'}
      {' '}to{' '}
      {appliedDates.end_date || 'Present'}
    </p>

    <p>
      <strong>Prepared on:</strong>{' '}
      {new Date().toLocaleDateString('en-KE')}
    </p>
  </div>

  <h3>Financial Summary</h3>

  <table className="finance-report-table">
    <tbody>
      <tr>
        <td>Confirmed Rental Income</td>
        <td>{formatCurrency(summary?.confirmed_rental_income)}</td>
      </tr>
      <tr>
        <td>Operating Expenses</td>
        <td>{formatCurrency(summary?.total_expenses)}</td>
      </tr>
      <tr className="finance-report-total">
        <td>Net Operating Position</td>
        <td>{formatCurrency(summary?.net_operating_position)}</td>
      </tr>
    </tbody>
  </table>

  <h3>Expense Breakdown</h3>

  <table className="finance-report-table">
    <thead>
      <tr>
        <th>Category</th>
        <th>Amount</th>
      </tr>
    </thead>
    <tbody>
      {summary?.expense_breakdown?.map((item) => (
        <tr key={item.category}>
          <td>{item.category_label}</td>
          <td>{formatCurrency(item.total)}</td>
        </tr>
      ))}
    </tbody>
  </table>

  <h3>Customer Order Collections</h3>

  <p className="finance-report-note">
    These collections are reported separately because they may
    represent money collected on behalf of vendors. They are not
    included in ShelfSpace rental income.
  </p>

  <table className="finance-report-table">
    <tbody>
      <tr>
        <td>Confirmed Collections</td>
        <td>{formatCurrency(summary?.confirmed_order_collections)}</td>
      </tr>
      <tr>
        <td>Pending Collections</td>
        <td>{formatCurrency(summary?.pending_order_collections)}</td>
      </tr>
      <tr>
        <td>Outstanding Order Balances</td>
        <td>{formatCurrency(summary?.outstanding_order_balances)}</td>
      </tr>
      <tr>
        <td>Outstanding Rental Balance</td>
        <td>{formatCurrency(summary?.outstanding_rental_balance)}</td>
      </tr>
    </tbody>
  </table>

  <p className="finance-report-footer">
    ShelfSpace Management System — End of Report
  </p>

</section>

      {/* Expense form and history */}
      <div className="finance-content-grid">

        <section className="finance-section expense-form-section">
          <div className="finance-section-heading">
            <div>
              <h3>Record a Business Expense</h3>
              <p>Enter a new expense for ShelfSpace.</p>
            </div>
          </div>

          <form className="finance-form" onSubmit={handleSubmit}>

            <div className="finance-form-group">
              <label htmlFor="description">
                Expense Description *
              </label>
              <input
                id="description"
                name="description"
                value={form.description}
                onChange={handleChange}
                placeholder="e.g. Office stationery"
                required
              />
            </div>

            <div className="finance-form-row">

              <div className="finance-form-group">
                <label htmlFor="category">Category *</label>
                <select
                  id="category"
                  name="category"
                  value={form.category}
                  onChange={handleChange}
                >
                  <option value="RENT">Rent</option>
                  <option value="SALARIES">Salaries</option>
                  <option value="TRANSPORT">Transport</option>
                  <option value="UTILITIES">Utilities</option>
                  <option value="INTERNET">Internet</option>
                  <option value="MARKETING">Marketing</option>
                  <option value="PACKAGING">Packaging</option>
                  <option value="MAINTENANCE">Maintenance</option>
                  <option value="SUPPLIES">Office Supplies</option>
                  <option value="OTHER">Other</option>
                </select>
              </div>

              <div className="finance-form-group">
                <label htmlFor="amount">Amount (KSh) *</label>
                <input
                  id="amount"
                  name="amount"
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={form.amount}
                  onChange={handleChange}
                  placeholder="0.00"
                  required
                />
              </div>

            </div>

            <div className="finance-form-row">

              <div className="finance-form-group">
                <label htmlFor="payment_method">
                  Payment Method *
                </label>
                <select
                  id="payment_method"
                  name="payment_method"
                  value={form.payment_method}
                  onChange={handleChange}
                >
                  <option value="MPESA">M-Pesa</option>
                  <option value="CASH">Cash</option>
                  <option value="BANK">Bank Transfer</option>
                  <option value="OTHER">Other</option>
                </select>
              </div>

              <div className="finance-form-group">
                <label htmlFor="expense_date">Expense Date *</label>
                <input
                  id="expense_date"
                  name="expense_date"
                  type="date"
                  value={form.expense_date}
                  onChange={handleChange}
                  required
                />
              </div>

            </div>

            <div className="finance-form-group">
              <label htmlFor="payee">Paid To</label>
              <input
                id="payee"
                name="payee"
                value={form.payee}
                onChange={handleChange}
                placeholder="Business or person's name"
              />
            </div>

            <div className="finance-form-group">
              <label htmlFor="reference">Transaction Reference</label>
              <input
                id="reference"
                name="reference"
                value={form.reference}
                onChange={handleChange}
                placeholder="M-Pesa code or bank reference"
              />
            </div>

            <div className="finance-form-group">
              <label htmlFor="notes">Additional Notes</label>
              <textarea
                id="notes"
                name="notes"
                value={form.notes}
                onChange={handleChange}
                rows="3"
                placeholder="Additional information..."
              />
            </div>

            <button
              type="submit"
              className="finance-submit-button"
              disabled={saving}
            >
              {saving ? 'Saving Expense...' : '+ Record Expense'}
            </button>

          </form>
        </section>

        <section className="finance-section expense-history-section">
          <div className="finance-section-heading">
            <div>
              <h3>Expense History</h3>
              <p>
                {appliedDates.start_date || appliedDates.end_date
                  ? 'Expenses within the selected reporting period.'
                  : 'All recorded business expenses.'}
              </p>
            </div>
          </div>

          {expenses.length > 0 ? (
            <div className="finance-table-wrapper">
              <table className="finance-table">
                <thead>
                  <tr>
                    <th>Description</th>
                    <th>Category</th>
                    <th>Amount</th>
                    <th>Date</th>
                  </tr>
                </thead>

                <tbody>
                  {expenses.map((expense) => (
                    <tr key={expense.id}>
                      <td>
                        <strong>{expense.description}</strong>
                        <small>
                          {expense.payee || 'No payee recorded'}
                        </small>
                      </td>
                      <td>{expense.category}</td>
                      <td>{formatCurrency(expense.amount)}</td>
                      <td>{expense.expense_date}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="finance-empty-state">
              <span>◇</span>
              <p>No expenses have been recorded in this period.</p>
            </div>
          )}
        </section>

      </div>

    </div>
  )
}

export default Finance
