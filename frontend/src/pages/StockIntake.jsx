
import { useEffect, useState } from 'react'

const API = 'http://localhost:8000/api/inventory'

function StockIntake() {
  const [vendors, setVendors] = useState([])
  const [products, setProducts] = useState([])
  const [intakes, setIntakes] = useState([])
  const [intakeItems, setIntakeItems] = useState([])

  const [selectedVendor, setSelectedVendor] = useState('')
  const [notes, setNotes] = useState('')
  const [selectedIntake, setSelectedIntake] = useState('')
  const [selectedProduct, setSelectedProduct] = useState('')
  const [quantity, setQuantity] = useState('')
  const [verifiedQuantities, setVerifiedQuantities] = useState({})

  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')


const getCsrfToken = () => {
  const cookie = document.cookie
    .split('; ')
    .find((row) => row.startsWith('csrftoken='))

  return cookie ? decodeURIComponent(cookie.split('=')[1]) : ''
}

const request = async (url, options = {}) => {
  const method = (options.method || 'GET').toUpperCase()

  const response = await fetch(`${API}${url}`, {
    credentials: 'include',
    ...options,
    headers: {
      Accept: 'application/json',
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(method !== 'GET' && method !== 'HEAD'
        ? { 'X-CSRFToken': getCsrfToken() }
        : {}),
      ...options.headers,
    },
  })

  const data = await response.json().catch(() => ({}))

  if (!response.ok) {
    const detail =
      data.detail ||
      data.error ||
      Object.entries(data)
        .map(([key, value]) =>
          `${key}: ${Array.isArray(value) ? value.join(', ') : value}`
        )
        .join(' | ')

    throw new Error(detail || `Request failed (${response.status})`)
  }

  return data
}

  const loadData = async () => {
    try {
      setLoading(true)
      setError('')

      const [vendorData, productData, intakeData, itemData] =
        await Promise.all([
          request('/vendors/'),
          request('/products/'),
          request('/stock-intakes/'),
          request('/stock-intake-items/'),
        ])

      setVendors(vendorData)
      setProducts(productData)
      setIntakes(intakeData)
      setIntakeItems(itemData)
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
  const initialize = async () => {
    try {
      await fetch('http://localhost:8000/api/csrf/', {
        credentials: 'include',
      })

      await loadData()
    } catch (err) {
      setError('Could not connect to the server.')
      setLoading(false)
    }
  }

  initialize()
}, [])

  const createIntake = async (event) => {
    event.preventDefault()

    if (!selectedVendor) {
      setError('Please select a vendor.')
      return
    }

    try {
      setSaving(true)
      setError('')
      setMessage('')

      const newIntake = await request('/stock-intakes/', {
        method: 'POST',
        body: JSON.stringify({
          vendor: Number(selectedVendor),
          notes,
        }),
      })

      await loadData()

      setSelectedIntake(String(newIntake.id))
      setSelectedVendor('')
      setNotes('')
      setMessage('Stock intake created successfully. You can now add products.')
    } catch (err) {
      setError(err.message)
    } finally {
      setSaving(false)
    }
  }

  const addIntakeItem = async (event) => {
    event.preventDefault()

    if (!selectedIntake || !selectedProduct || !quantity) {
      setError('Please select an intake, product and quantity.')
      return
    }

    if (Number(quantity) <= 0) {
      setError('Quantity must be greater than zero.')
      return
    }

    try {
      setSaving(true)
      setError('')
      setMessage('')

      await request('/stock-intake-items/', {
        method: 'POST',
        body: JSON.stringify({
          intake: Number(selectedIntake),
          product: Number(selectedProduct),
          quantity_submitted: Number(quantity),
        }),
      })

      await loadData()

      setQuantity('')
      setSelectedProduct('')
      setMessage('Product added to the stock intake successfully.')
    } catch (err) {
      setError(err.message)
    } finally {
      setSaving(false)
    }
  }

  const updateVerifiedQuantity = (itemId, value) => {
    setVerifiedQuantities((previous) => ({
      ...previous,
      [itemId]: value,
    }))
  }

  const verifyIntake = async (intakeId) => {
    const items = intakeItems.filter(
      (item) => item.intake === intakeId
    )

    if (items.length === 0) {
      setError('Add products to this intake before verifying it.')
      return
    }

    const quantities = {}

    for (const item of items) {
      const value = verifiedQuantities[item.id]

      if (value === undefined || value === '') {
        setError('Enter the verified quantity for every product.')
        return
      }

      if (!Number.isInteger(Number(value)) || Number(value) < 0) {
        setError('Verified quantities must be whole numbers and cannot be negative.')
        return
      }

      quantities[item.id] = Number(value)
    }

    const confirmed = window.confirm(
      'Verify these quantities and update inventory? This action should only be done after physically counting the stock.'
    )

    if (!confirmed) return

    try {
      setSaving(true)
      setError('')
      setMessage('')

      await request(`/stock-intakes/${intakeId}/verify/`, {
        method: 'POST',
        body: JSON.stringify({
          verified_quantities: quantities,
        }),
      })

      await loadData()
      setVerifiedQuantities({})
      setMessage('Stock intake verified. Inventory has been updated.')
    } catch (err) {
      setError(err.message)
    } finally {
      setSaving(false)
    }
  }

  const getVendorName = (vendorId) => {
    const vendor = vendors.find((item) => item.id === vendorId)
    return vendor?.business_name || `Vendor #${vendorId}`
  }

  const getProductName = (productId) => {
    const product = products.find((item) => item.id === productId)
    return product?.name || `Product #${productId}`
  }

  const pendingIntakes = intakes.filter(
    (intake) => intake.status === 'PENDING'
  )

  if (loading) {
    return <div className="panel">Loading stock intake records...</div>
  }

  return (
    <div className="inventory-page">
      <div className="page-intro">
        <div>
          <h2>Stock Intake Management</h2>
          <p>Record incoming vendor stock and verify received quantities.</p>
        </div>
        <button className="primary-button" onClick={loadData}>
          ↻ Refresh
        </button>
      </div>

      {error && (
        <div className="panel" role="alert" style={{ color: '#b42318', marginBottom: '18px' }}>
          {error}
        </div>
      )}

      {message && (
        <div className="panel" role="status" style={{ marginBottom: '18px' }}>
          {message}
        </div>
      )}

      <div className="stats-grid">
        <div className="stat-card">
          <div className="stat-top">
            <span>Total Intakes</span>
            <div className="stat-icon">▤</div>
          </div>
          <h3>{intakes.length}</h3>
          <p>Recorded stock deliveries</p>
        </div>

        <div className="stat-card">
          <div className="stat-top">
            <span>Pending Verification</span>
            <div className="stat-icon">◷</div>
          </div>
          <h3>{pendingIntakes.length}</h3>
          <p>Awaiting management review</p>
        </div>

        <div className="stat-card">
          <div className="stat-top">
            <span>Products</span>
            <div className="stat-icon">▦</div>
          </div>
          <h3>{products.length}</h3>
          <p>Registered products</p>
        </div>
      </div>

      <div className="content-grid">
        <section className="panel">
          <div className="panel-heading">
            <div>
              <h3>Create Stock Intake</h3>
              <p>Record a new stock delivery from a vendor.</p>
            </div>
          </div>

          <form onSubmit={createIntake}>
            <div className="form-group">
              <label htmlFor="intake-vendor">Vendor *</label>
              <select
                id="intake-vendor"
                value={selectedVendor}
                onChange={(event) => setSelectedVendor(event.target.value)}
                required
              >
                <option value="">Select vendor</option>
                {vendors.filter((vendor) => vendor.is_active).map((vendor) => (
                  <option key={vendor.id} value={vendor.id}>
                    {vendor.business_name}
                  </option>
                ))}
              </select>
            </div>

            <div className="form-group">
              <label htmlFor="intake-notes">Notes</label>
              <textarea
                id="intake-notes"
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                placeholder="Enter delivery details or additional notes..."
                rows="3"
              />
            </div>

            <button className="primary-button" type="submit" disabled={saving}>
              {saving ? 'Saving...' : '+ Create Intake'}
            </button>
          </form>
        </section>

        <section className="panel">
          <div className="panel-heading">
            <div>
              <h3>Add Products to Intake</h3>
              <p>Record products and quantities submitted by the vendor.</p>
            </div>
          </div>

          <form onSubmit={addIntakeItem}>
            <div className="form-group">
              <label htmlFor="select-intake">Stock Intake *</label>
              <select
                id="select-intake"
                value={selectedIntake}
                onChange={(event) => setSelectedIntake(event.target.value)}
                required
              >
                <option value="">Select pending intake</option>
                {pendingIntakes.map((intake) => (
                  <option key={intake.id} value={intake.id}>
                    Intake #{intake.id} — {getVendorName(intake.vendor)}
                  </option>
                ))}
              </select>
            </div>

            <div className="form-group">
              <label htmlFor="select-product">Product *</label>
              <select
                id="select-product"
                value={selectedProduct}
                onChange={(event) => setSelectedProduct(event.target.value)}
                required
              >
                <option value="">Select product</option>
                {products.filter((product) => product.is_active).map((product) => (
                  <option key={product.id} value={product.id}>
                    {product.name} — {getVendorName(product.vendor)}
                  </option>
                ))}
              </select>
            </div>

            <div className="form-group">
              <label htmlFor="submitted-quantity">Quantity Submitted *</label>
              <input
                id="submitted-quantity"
                type="number"
                min="1"
                step="1"
                value={quantity}
                onChange={(event) => setQuantity(event.target.value)}
                required
              />
            </div>

            <button
              className="primary-button"
              type="submit"
              disabled={saving || pendingIntakes.length === 0}
            >
              {saving ? 'Saving...' : '+ Add Product'}
            </button>
          </form>
        </section>
      </div>

      <section className="panel" style={{ marginTop: '20px' }}>
        <div className="panel-heading">
          <div>
            <h3>Stock Intake Records</h3>
            <p>Review submitted stock and verify physical quantities received.</p>
          </div>
        </div>

        {intakes.length === 0 ? (
          <p>No stock intake records yet.</p>
        ) : (
          intakes.map((intake) => {
            const items = intakeItems.filter(
              (item) => item.intake === intake.id
            )

            return (
              <div
                key={intake.id}
                style={{
                  borderTop: '1px solid var(--border)',
                  padding: '18px 0',
                }}
              >
                <div className="panel-heading">
                  <div>
                    <h3>Intake #{intake.id}</h3>
                    <p>{getVendorName(intake.vendor)}</p>
                    {intake.notes && <p>{intake.notes}</p>}
                  </div>

                  <span className="status">
                    {intake.status}
                  </span>
                </div>

                {items.length === 0 ? (
                  <p>No products have been added to this intake yet.</p>
                ) : (
                  <div className="table-wrapper">
                    <table>
                      <thead>
                        <tr>
                          <th>PRODUCT</th>
                          <th>QUANTITY SUBMITTED</th>
                          <th>VERIFIED QUANTITY</th>
                        </tr>
                      </thead>
                      <tbody>
                        {items.map((item) => (
                          <tr key={item.id}>
                            <td>{getProductName(item.product)}</td>
                            <td>{item.quantity_submitted}</td>
                            <td>
                              {intake.status === 'PENDING' ? (
                                <input
                                  type="number"
                                  min="0"
                                  step="1"
                                  value={verifiedQuantities[item.id] ?? ''}
                                  onChange={(event) =>
                                    updateVerifiedQuantity(
                                      item.id,
                                      event.target.value
                                    )
                                  }
                                  placeholder="Counted quantity"
                                  style={{ width: '130px', padding: '8px' }}
                                />
                              ) : (
                                item.quantity_verified ?? '—'
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {intake.status === 'PENDING' && items.length > 0 && (
                  <button
                    className="primary-button"
                    style={{ marginTop: '15px' }}
                    onClick={() => verifyIntake(intake.id)}
                    disabled={saving}
                  >
                    Verify Stock
                  </button>
                )}
              </div>
            )
          })
        )}
      </section>
    </div>
  )
}

export default StockIntake
