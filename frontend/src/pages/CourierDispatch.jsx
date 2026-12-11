
import { useEffect, useState } from 'react'

const API = 'http://localhost:8000/api/fulfillment'
const CSRF_URL = 'http://localhost:8000/api/csrf/'

function getCsrfToken() {
  const cookie = document.cookie
    .split('; ')
    .find(row => row.startsWith('csrftoken='))

  return cookie ? cookie.split('=')[1] : ''
}

async function postAction(url, body = {}) {
  await fetch(CSRF_URL, { credentials: 'include' })

  const response = await fetch(url, {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      'X-CSRFToken': getCsrfToken()
    },
    body: JSON.stringify(body)
  })

  const data = await response.json()

  if (!response.ok) {
    throw new Error(
      data.detail || JSON.stringify(data)
    )
  }

  return data
}

function CourierDispatch() {
  const [orders, setOrders] = useState([])
  const [dispatches, setDispatches] = useState([])
  const [riders, setRiders] = useState([])

  const [form, setForm] = useState({
    order_id: '',
    courier_name: '',
    destination_city: '',
    courier_cost: '',
    notes: ''
  })

  const [riderSelections, setRiderSelections] = useState({})
  const [receiptSelections, setReceiptSelections] = useState({})

  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  async function loadData() {
    try {
      setLoading(true)
      setError('')

      const [
        ordersResponse,
        dispatchesResponse,
        ridersResponse
      ] = await Promise.all([
        fetch(`${API}/orders/`, {
          credentials: 'include'
        }),
        fetch(`${API}/courier-dispatches/`, {
          credentials: 'include'
        }),
        fetch(`${API}/riders/`, {
          credentials: 'include'
        })
      ])

      if (
        !ordersResponse.ok ||
        !dispatchesResponse.ok ||
        !ridersResponse.ok
      ) {
        throw new Error(
          'Unable to load courier information. Check your login.'
        )
      }

      const ordersData = await ordersResponse.json()
      const dispatchesData = await dispatchesResponse.json()
      const ridersData = await ridersResponse.json()

      const allOrders = Array.isArray(ordersData)
        ? ordersData
        : ordersData.results || []

      const allDispatches = Array.isArray(dispatchesData)
        ? dispatchesData
        : dispatchesData.results || []

      const allRiders = Array.isArray(ridersData)
        ? ridersData
        : ridersData.results || []

      setOrders(
        allOrders.filter(order =>
          order.fulfillment_method === 'COURIER'
        )
      )

      setDispatches(allDispatches)
      setRiders(allRiders)

    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadData()
  }, [])

  function updateForm(event) {
    const { name, value } = event.target

    setForm(previous => ({
      ...previous,
      [name]: value
    }))
  }

  async function registerDispatch(event) {
    event.preventDefault()

    try {
      setSaving(true)
      setError('')
      setMessage('')

      await postAction(
        `${API}/courier-dispatches/`,
        {
          ...form,
          order_id: Number(form.order_id),
          courier_cost: Number(form.courier_cost)
        }
      )

      setMessage(
        'Courier dispatch registered successfully.'
      )

      setForm({
        order_id: '',
        courier_name: '',
        destination_city: '',
        courier_cost: '',
        notes: ''
      })

      await loadData()

    } catch (err) {
      setError(err.message)
    } finally {
      setSaving(false)
    }
  }

  async function assignRider(dispatch) {
    const riderId = riderSelections[dispatch.id]

    if (!riderId) {
      setError('Please select a rider.')
      return
    }

    try {
      setError('')
      setMessage('')

      await postAction(
        `${API}/courier-dispatches/${dispatch.id}/assign/`,
        {
          rider_id: Number(riderId)
        }
      )

      setMessage('Rider assigned successfully.')
      await loadData()

    } catch (err) {
      setError(err.message)
    }
  }

  async function recordReceipt(dispatch) {
    const receiptReference =
      receiptSelections[dispatch.id]

    if (!receiptReference?.trim()) {
      setError('Enter the courier receipt reference.')
      return
    }

    try {
      setError('')
      setMessage('')

      await postAction(
        `${API}/courier-dispatches/${dispatch.id}/receipt/`,
        {
          receipt_reference: receiptReference.trim()
        }
      )

      setMessage('Courier receipt recorded successfully.')
      await loadData()

    } catch (err) {
      setError(err.message)
    }
  }

  async function confirmDispatch(dispatch) {
    const confirmed = window.confirm(
      `Confirm dispatch of ${dispatch.order_reference} to ${dispatch.destination_city}?`
    )

    if (!confirmed) return

    try {
      setError('')
      setMessage('')

      await postAction(
        `${API}/courier-dispatches/${dispatch.id}/confirm/`
      )

      setMessage('Courier dispatch confirmed successfully.')
      await loadData()

    } catch (err) {
      setError(err.message)
    }
  }

  const completedDispatches = dispatches.filter(
    dispatch => dispatch.status === 'DISPATCHED'
  )

  const pendingDispatches = dispatches.filter(
    dispatch =>
      dispatch.status !== 'DISPATCHED' &&
      dispatch.status !== 'CANCELLED'
  )

  const registeredOrderIds = dispatches.map(
    dispatch => Number(dispatch.order)
  )

  const availableOrders = orders.filter(order =>
    ['SUBMITTED', 'PROCESSING'].includes(order.status) &&
    !registeredOrderIds.includes(Number(order.id))
  )

  if (loading) {
    return (
      <div className="page-container">
        Loading courier dispatches...
      </div>
    )
  }

  return (
    <div className="page-container courier-page">

      {/* PAGE HEADER */}
      <div className="page-header courier-page-header">
        <div>
          <span className="courier-eyebrow">
            OPERATIONS MANAGEMENT
          </span>

          <h1>Courier Dispatches</h1>

          <p>
            Manage upcountry parcels and courier deliveries.
          </p>
        </div>

        <button
          className="primary-button"
          onClick={loadData}
        >
          ↻ Refresh
        </button>
      </div>

      {/* NOTIFICATIONS */}
      {message && (
        <div className="success-message">
          {message}
        </div>
      )}

      {error && (
        <div className="error-message">
          {error}
        </div>
      )}

      {/* SUMMARY CARDS */}
      <div className="stats-grid courier-stats">

        <div className="stat-card">
          <span>Total Dispatches</span>
          <h2>{dispatches.length}</h2>
          <small>All registered parcels</small>
        </div>

        <div className="stat-card">
          <span>Pending Dispatches</span>
          <h2>{pendingDispatches.length}</h2>
          <small>Awaiting final dispatch</small>
        </div>

        <div className="stat-card">
          <span>Completed Dispatches</span>
          <h2>{completedDispatches.length}</h2>
          <small>Successfully dispatched</small>
        </div>

      </div>

      {/* REGISTRATION FORM */}
      <div className="content-card courier-form-card">

        <div className="courier-form-heading">
          <div>
            <span className="courier-eyebrow">
              PARCEL MANAGEMENT
            </span>

            <h2>Register Courier Dispatch</h2>

            <p>
              Record an upcountry parcel before sending it
              to the courier office.
            </p>
          </div>

        </div>

        <form
          onSubmit={registerDispatch}
          className="courier-form"
        >

          <div className="courier-form-grid">

            <div className="courier-field">
              <label>Customer Order</label>

              <select
                name="order_id"
                value={form.order_id}
                onChange={updateForm}
                required
              >
                <option value="">
                  Select customer order
                </option>

                {availableOrders.map(order => (
                  <option
                    key={order.id}
                    value={order.id}
                  >
                    {order.order_reference} — {order.customer_name}
                  </option>
                ))}
              </select>

              <small>
                Select the customer's upcountry order.
              </small>
            </div>

            <div className="courier-field">
              <label>Courier Company</label>

              <input
                name="courier_name"
                value={form.courier_name}
                onChange={updateForm}
                placeholder="e.g. G4S, Wells Fargo"
                required
              />
            </div>

            <div className="courier-field">
              <label>Destination City</label>

              <input
                name="destination_city"
                value={form.destination_city}
                onChange={updateForm}
                placeholder="e.g. Mombasa"
                required
              />
            </div>

            <div className="courier-field">
              <label>Courier Cost (KSh)</label>

              <input
                type="number"
                name="courier_cost"
                min="0"
                step="0.01"
                value={form.courier_cost}
                onChange={updateForm}
                placeholder="Enter courier charge"
                required
              />

              <small>
                Amount charged by the courier company.
              </small>
            </div>

            <div className="courier-field courier-notes-field">
              <label>
                Additional Notes
                <span> Optional</span>
              </label>

              <textarea
                name="notes"
                value={form.notes}
                onChange={updateForm}
                placeholder="Add parcel details or special dispatch instructions..."
                rows="4"
              />
            </div>

          </div>

          <div className="courier-form-footer">

            <p>
              Check that all parcel details are correct
              before registration.
            </p>

            <button
              className="primary-button courier-submit"
              type="submit"
              disabled={saving}
            >
              {saving ? 'Registering...' : 'Register Dispatch →'}
            </button>

          </div>

        </form>
      </div>

      {/* DISPATCH RECORDS */}
      <div className="content-card courier-records-card">

        <div className="courier-records-heading">
          <div>
            <span className="courier-eyebrow">
              DISPATCH TRACKING
            </span>

            <h2>Courier Dispatch Records</h2>

            <p>
              Monitor courier parcels, assigned riders
              and dispatch confirmation.
            </p>
          </div>
        </div>

        {dispatches.length === 0 ? (
          <p>No courier dispatches registered yet.</p>
        ) : (

          <div className="table-wrapper courier-table-wrapper">

            <table className="courier-table">
              <thead>
                <tr>
                  <th>Order Reference</th>
                  <th>Customer</th>
                  <th>Phone</th>
                  <th>Courier</th>
                  <th>Destination</th>
                  <th>Rider</th>
                  <th>Cost</th>
                  <th>Status</th>
                  <th>Receipt</th>
                  <th>Actions</th>
                </tr>
              </thead>

              <tbody>
                {dispatches.map(dispatch => (

                  <tr key={dispatch.id}>

                    <td>
                      <strong>
                        {dispatch.order_reference}
                      </strong>
                    </td>

                    <td>{dispatch.customer_name}</td>

                    <td>{dispatch.customer_phone}</td>

                    <td>{dispatch.courier_name}</td>

                    <td>{dispatch.destination_city}</td>

                    <td>
                      {dispatch.rider_username || 'Not assigned'}
                    </td>

                    <td>
                      KSh {Number(
                        dispatch.courier_cost
                      ).toLocaleString()}
                    </td>

                    <td>
                      <span className={`courier-status ${dispatch.status.toLowerCase()}`}>
                        {dispatch.status.replaceAll('_', ' ')}
                      </span>
                    </td>

                    <td>
                      {dispatch.dispatch_receipt_reference || 'Pending'}
                    </td>

                    <td className="courier-actions">

                      {dispatch.status === 'AWAITING_DISPATCH' && (
                        <div className="courier-action-group">

                          <select
                            value={riderSelections[dispatch.id] || ''}
                            onChange={event =>
                              setRiderSelections(previous => ({
                                ...previous,
                                [dispatch.id]: event.target.value
                              }))
                            }
                          >
                            <option value="">
                              Select rider
                            </option>

                            {riders.map(rider => (
                              <option
                                key={rider.id}
                                value={rider.id}
                              >
                                {rider.username}
                              </option>
                            ))}
                          </select>

                          <button
                            className="primary-button"
                            onClick={() => assignRider(dispatch)}
                          >
                            Assign
                          </button>

                        </div>
                      )}

                      {dispatch.status === 'ASSIGNED_TO_RIDER' && (
                        <div className="courier-action-group">

                          <input
                            placeholder="Receipt reference"
                            value={receiptSelections[dispatch.id] || ''}
                            onChange={event =>
                              setReceiptSelections(previous => ({
                                ...previous,
                                [dispatch.id]: event.target.value
                              }))
                            }
                          />

                          <button
                            className="primary-button"
                            onClick={() => recordReceipt(dispatch)}
                          >
                            Record Receipt
                          </button>

                        </div>
                      )}

                      {dispatch.status === 'AT_COURIER' && (
                        <button
                          className="primary-button"
                          onClick={() => confirmDispatch(dispatch)}
                        >
                          Confirm Dispatch
                        </button>
                      )}

                      {dispatch.status === 'DISPATCHED' && (
                        <span className="courier-complete">
                          ✓ Dispatched
                        </span>
                      )}

                    </td>

                  </tr>

                ))}
              </tbody>
            </table>

          </div>
        )}

      </div>

    </div>
  )
}

export default CourierDispatch
