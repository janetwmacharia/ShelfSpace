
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
    throw new Error(data.detail || JSON.stringify(data))
  }

  return data
}

function CustomerPickup() {
  const [orders, setOrders] = useState([])
  const [pickups, setPickups] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  async function loadData() {
    try {
      setLoading(true)
      setError('')

      const [ordersResponse, pickupsResponse] = await Promise.all([
        fetch(`${API}/orders/`, { credentials: 'include' }),
        fetch(`${API}/pickups/`, { credentials: 'include' })
      ])

      if (!ordersResponse.ok || !pickupsResponse.ok) {
        throw new Error('Unable to load pickup information. Check your login.')
      }

      const ordersData = await ordersResponse.json()
      const pickupsData = await pickupsResponse.json()

      const allOrders = Array.isArray(ordersData)
        ? ordersData
        : ordersData.results || []

      setOrders(
        allOrders.filter(order =>
          order.fulfillment_method === 'CUSTOMER_PICKUP'
        )
      )

      setPickups(
        Array.isArray(pickupsData)
          ? pickupsData
          : pickupsData.results || []
      )
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadData()
  }, [])

  async function receiveParcel(order) {
    try {
      setError('')
      setMessage('')

      await postAction(`${API}/pickups/`, {
        order_id: order.id
      })

      setMessage(`Parcel for ${order.customer_name} received successfully.`)
      await loadData()
    } catch (err) {
      setError(err.message)
    }
  }

  async function collectParcel(pickup) {
    const confirmed = window.confirm(
      `Confirm that ${pickup.customer_name} has collected this parcel?`
    )

    if (!confirmed) return

    try {
      setError('')
      setMessage('')

      await postAction(`${API}/pickups/${pickup.id}/collect/`)

      setMessage(`Parcel ${pickup.pickup_reference} collected successfully.`)
      await loadData()
    } catch (err) {
      setError(err.message)
    }
  }

  const awaitingCollection = pickups.filter(
    pickup => pickup.status === 'AWAITING_COLLECTION'
  )

  const collected = pickups.filter(
    pickup => pickup.status === 'COLLECTED'
  )

  const receivedOrderIds = pickups.map(pickup => Number(pickup.order))

  const pendingOrders = orders.filter(order =>
    ['SUBMITTED', 'PROCESSING'].includes(order.status) &&
    !receivedOrderIds.includes(Number(order.id))
  )

  if (loading) {
    return <div className="page-container">Loading customer pickups...</div>
  }

  return (
    <div className="page-container pickup-page">
      <div className="page-header">
        <div>
          <h1>Customer Pickup</h1>
          <p>Receive parcels and manage customer collections.</p>
        </div>

        <button className="primary-button" onClick={loadData}>
          Refresh
        </button>
      </div>

      {message && <div className="success-message">{message}</div>}
      {error && <div className="error-message">{error}</div>}

      <div className="stats-grid">
        <div className="stat-card">
          <span>Total Pickups</span>
          <h2>{pickups.length}</h2>
        </div>

        <div className="stat-card">
          <span>Awaiting Collection</span>
          <h2>{awaitingCollection.length}</h2>
        </div>

        <div className="stat-card">
          <span>Collected</span>
          <h2>{collected.length}</h2>
        </div>
      </div>

      <div className="content-card">
        <h2>Orders Awaiting Parcel Receipt</h2>
        <p>Record customer parcels when vendors bring them to ShelfSpace.</p>

        {pendingOrders.length === 0 ? (
          <p>No pending customer pickup orders.</p>
        ) : (
          <div className="table-wrapper">
            <table>
              <thead>
                <tr>
                  <th>Order Reference</th>
                  <th>Customer</th>
                  <th>Phone</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>

              <tbody>
                {pendingOrders.map(order => (
                  <tr key={order.id}>
                    <td>{order.order_reference}</td>
                    <td>{order.customer_name}</td>
                    <td>{order.customer_phone}</td>
                    <td>{order.status}</td>
                    <td>
                      <button
                        className="primary-button"
                        onClick={() => receiveParcel(order)}
                      >
                        Receive Parcel
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="content-card">
        <h2>Awaiting Customer Collection</h2>

        {awaitingCollection.length === 0 ? (
          <p>No parcels are awaiting collection.</p>
        ) : (
          <div className="table-wrapper">
            <table>
              <thead>
                <tr>
                  <th>Pickup Reference</th>
                  <th>Customer</th>
                  <th>Phone</th>
                  <th>Vendor</th>
                  <th>Received At</th>
                  <th>Action</th>
                </tr>
              </thead>

              <tbody>
                {awaitingCollection.map(pickup => (
                  <tr key={pickup.id}>
                    <td>{pickup.pickup_reference}</td>
                    <td>{pickup.customer_name}</td>
                    <td>{pickup.customer_phone}</td>
                    <td>{pickup.vendor_name}</td>
                    <td>
                      {pickup.received_at
                        ? new Date(pickup.received_at).toLocaleString()
                        : '—'}
                    </td>
                    <td>
                      <button
                        className="primary-button"
                        onClick={() => collectParcel(pickup)}
                      >
                        Mark as Collected
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="content-card">
        <h2>Collection History</h2>

        {collected.length === 0 ? (
          <p>No completed collections yet.</p>
        ) : (
          <div className="table-wrapper">
            <table>
              <thead>
                <tr>
                  <th>Pickup Reference</th>
                  <th>Customer</th>
                  <th>Phone</th>
                  <th>Vendor</th>
                  <th>Collection Date</th>
                  <th>Status</th>
                </tr>
              </thead>

              <tbody>
                {collected.map(pickup => (
                  <tr key={pickup.id}>
                    <td>{pickup.pickup_reference}</td>
                    <td>{pickup.customer_name}</td>
                    <td>{pickup.customer_phone}</td>
                    <td>{pickup.vendor_name}</td>
                    <td>
                      {pickup.collected_at
                        ? new Date(pickup.collected_at).toLocaleString()
                        : '—'}
                    </td>
                    <td>
  <span className="pickup-status collected">
    {pickup.status.replaceAll('_', ' ')}
  </span>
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

export default CustomerPickup
