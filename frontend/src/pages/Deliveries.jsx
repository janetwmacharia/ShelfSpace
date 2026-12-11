
import { useEffect, useState } from 'react'

const API = 'http://localhost:8000/api/fulfillment'
const CSRF_URL = 'http://localhost:8000/api/csrf/'

function getCsrfToken() {
  const cookie = document.cookie
    .split('; ')
    .find(row => row.startsWith('csrftoken='))

  return cookie ? cookie.split('=')[1] : ''
}

function getDeliveryStatusClass(status) {
  const classes = {
    READY: 'ready',
    ASSIGNED: 'assigned',
    ACCEPTED: 'accepted',
    PICKED_UP: 'picked-up',
    IN_TRANSIT: 'in-transit',
    OUT_FOR_DELIVERY: 'out-for-delivery',
    COMPLETED: 'completed',
    DELIVERED: 'completed',
    DISPATCHED: 'completed',
    CANCELLED: 'cancelled'
  }

  return classes[status] || 'pending'
}

function readableStatus(status) {
  return String(status || '')
    .replaceAll('_', ' ')
}

async function postAction(url, body = {}) {
  await fetch(CSRF_URL, {
    credentials: 'include'
  })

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
      data.detail || JSON.stringify(data) || 'The action failed.'
    )
  }

  return data
}

function Deliveries() {
  const [orders, setOrders] = useState([])
  const [assignments, setAssignments] = useState([])
  const [riders, setRiders] = useState([])
  const [selectedRiders, setSelectedRiders] = useState({})
  const [loading, setLoading] = useState(true)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  async function loadData() {
    try {
      setLoading(true)
      setError('')

      const [
        ordersResponse,
        assignmentsResponse,
        ridersResponse
      ] = await Promise.all([
        fetch(`${API}/orders/`, {
          credentials: 'include'
        }),
        fetch(`${API}/rider-assignments/`, {
          credentials: 'include'
        }),
        fetch(`${API}/riders/`, {
          credentials: 'include'
        })
      ])

      if (
        !ordersResponse.ok ||
        !assignmentsResponse.ok ||
        !ridersResponse.ok
      ) {
        throw new Error(
          'Unable to load delivery information. Check your login.'
        )
      }

      const ordersData = await ordersResponse.json()
      const assignmentsData = await assignmentsResponse.json()
      const ridersData = await ridersResponse.json()

      const allOrders = Array.isArray(ordersData)
        ? ordersData
        : ordersData.results || []

      const allAssignments = Array.isArray(assignmentsData)
        ? assignmentsData
        : assignmentsData.results || []

      const allRiders = Array.isArray(ridersData)
        ? ridersData
        : ridersData.results || []

      setOrders(
        allOrders.filter(
          order => order.fulfillment_method === 'LOCAL_DELIVERY'
        )
      )

      setAssignments(allAssignments)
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

  function getAssignment(orderId) {
    return assignments.find(
      assignment =>
        Number(assignment.order) === Number(orderId)
    )
  }

  async function assignRider(order) {
    const riderId = selectedRiders[order.id]

    if (!riderId) {
      setError('Please select a rider first.')
      return
    }

    try {
      setError('')
      setMessage('')

      await postAction(`${API}/rider-assignments/`, {
        order: order.id,
        rider: Number(riderId)
      })

      setMessage(
        `Rider successfully assigned to ${order.order_reference}.`
      )

      await loadData()

    } catch (err) {
      setError(err.message)
    }
  }

  async function handOverOrder(order) {
    try {
      setError('')
      setMessage('')

      await postAction(
        `${API}/orders/${order.id}/handover/`
      )

      setMessage(
        `${order.order_reference} has been handed over to the rider.`
      )

      await loadData()

    } catch (err) {
      setError(err.message)
    }
  }

  // Orders that are ready and awaiting dispatch
  const readyOrders = orders.filter(
    order => order.status === 'READY'
  )

  const awaitingDispatch = orders.filter(order => {
    const assignment = getAssignment(order.id)

    return (
      order.status === 'READY' &&
      (
        !assignment ||
        ['ASSIGNED', 'ACCEPTED'].includes(assignment.status)
      )
    )
  })

  // Orders currently out for delivery
  const inProgressOrders = orders.filter(
    order => order.status === 'OUT_FOR_DELIVERY'
  )

  // Active rider assignments
  const activeDeliveries = assignments.filter(assignment =>
    ['ASSIGNED', 'ACCEPTED', 'PICKED_UP', 'IN_TRANSIT'].includes(
      assignment.status
    )
  )

  // Loading state
  if (loading) {
    return (
      <div className="page-container">
        Loading deliveries...
      </div>
    )
  }

  return (
  <div className="page-container deliveries-page">

      {/* PAGE HEADER */}

      <div className="page-header">
        <div>
          <h1>Deliveries</h1>
          <p>Assign riders and monitor local deliveries.</p>
        </div>

        <button
          className="primary-button"
          onClick={loadData}
        >
          Refresh
        </button>
      </div>

      {/* SUCCESS AND ERROR MESSAGES */}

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

      <div className="stats-grid">

        <div className="stat-card">
          <span>Local Delivery Orders</span>
          <h2>{orders.length}</h2>
        </div>

        <div className="stat-card">
          <span>Ready for Dispatch</span>
          <h2>{readyOrders.length}</h2>
        </div>

        <div className="stat-card">
          <span>Active Deliveries</span>
          <h2>{activeDeliveries.length}</h2>
        </div>

      </div>

      {/* ORDERS AWAITING DISPATCH */}

      <div className="content-card">

        <h2>Orders Awaiting Dispatch</h2>

        <p className="section-description">
          Assign a rider and hand over orders that are ready for dispatch.
        </p>

        {awaitingDispatch.length === 0 ? (

          <p>No orders are currently awaiting dispatch.</p>

        ) : (

          <div className="table-wrapper">

            <table>

              <thead>
                <tr>
                  <th>Order Reference</th>
                  <th>Customer</th>
                  <th>Delivery Address</th>
                  <th>Status</th>
                  <th>Rider</th>
                  <th>Action</th>
                </tr>
              </thead>

              <tbody>

                {awaitingDispatch.map(order => {

                  const assignment = getAssignment(order.id)

                  return (
                    <tr key={order.id}>

                      <td>
                        {order.order_reference}
                      </td>

                      <td>
                        {order.customer_name}
                        <br />
                        <small>
                          {order.customer_phone}
                        </small>
                      </td>

                      <td>
                        {order.delivery_address || '—'}
                      </td>

                      <td>
                        <span
                          className={`delivery-status ${getDeliveryStatusClass(order.status)}`}
                        >
                          {readableStatus(order.status)}
                        </span>
                      </td>

                      <td>
                        {assignment
                          ? `${assignment.rider_username} (${readableStatus(assignment.status)})`
                          : 'Not assigned'}
                      </td>

                      <td>

                        {!assignment && (
                          <div className="delivery-action">

                            <select
                              value={selectedRiders[order.id] || ''}
                              onChange={event =>
                                setSelectedRiders(previous => ({
                                  ...previous,
                                  [order.id]: event.target.value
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
                              onClick={() => assignRider(order)}
                            >
                              Assign Rider
                            </button>

                          </div>
                        )}

                        {assignment &&
                          ['ASSIGNED', 'ACCEPTED'].includes(
                            assignment.status
                          ) && (
                            <button
                              className="primary-button"
                              onClick={() => handOverOrder(order)}
                            >
                              Hand Over
                            </button>
                          )}

                      </td>

                    </tr>
                  )
                })}

              </tbody>

            </table>

          </div>
        )}

      </div>

      {/* DELIVERIES IN PROGRESS */}

      <div className="content-card">

        <h2>Deliveries in Progress</h2>

        <p className="section-description">
          Monitor orders that have been handed over for delivery.
        </p>

        {inProgressOrders.length === 0 ? (

          <p>No deliveries are currently in progress.</p>

        ) : (

          <div className="table-wrapper">

            <table>

              <thead>
                <tr>
                  <th>Order Reference</th>
                  <th>Customer</th>
                  <th>Delivery Address</th>
                  <th>Rider</th>
                  <th>Delivery Status</th>
                </tr>
              </thead>

              <tbody>

                {inProgressOrders.map(order => {

                  const assignment = getAssignment(order.id)

                  return (
                    <tr key={order.id}>

                      <td>
                        {order.order_reference}
                      </td>

                      <td>
                        {order.customer_name}
                        <br />
                        <small>
                          {order.customer_phone}
                        </small>
                      </td>

                      <td>
                        {order.delivery_address || '—'}
                      </td>

                      <td>
                        {assignment
                          ? assignment.rider_username
                          : 'Not assigned'}
                      </td>

                      <td>
                        <span
                          className={`delivery-status ${getDeliveryStatusClass(order.status)}`}
                        >
                          {readableStatus(order.status)}
                        </span>
                      </td>

                    </tr>
                  )
                })}

              </tbody>

            </table>

          </div>
        )}

      </div>

      {/* RIDER ASSIGNMENT HISTORY */}

      <div className="content-card">

        <h2>Rider Assignment History</h2>

        <p className="section-description">
          View rider assignments and their latest recorded statuses.
        </p>

        {assignments.length === 0 ? (

          <p>No rider assignments have been recorded yet.</p>

        ) : (

          <div className="table-wrapper">

            <table>

              <thead>
                <tr>
                  <th>Order Reference</th>
                  <th>Rider</th>
                  <th>Assignment Status</th>
                  <th>Assigned At</th>
                </tr>
              </thead>

              <tbody>

                {assignments.map(assignment => (

                  <tr key={assignment.id}>

                    <td>
                      {assignment.order_reference}
                    </td>

                    <td>
                      {assignment.rider_username}
                    </td>

                    <td>
                      <span
                        className={`delivery-status ${getDeliveryStatusClass(assignment.status)}`}
                      >
                        {readableStatus(assignment.status)}
                      </span>
                    </td>

                    <td>
                      {assignment.assigned_at
                        ? new Date(
                            assignment.assigned_at
                          ).toLocaleString()
                        : '—'}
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

export default Deliveries
