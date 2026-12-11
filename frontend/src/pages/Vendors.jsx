
import { useEffect, useState } from 'react'

const API_URL = 'http://localhost:8000/api/inventory/vendors/'

const emptyForm = {
  username: '',
  password: '',
  business_name: '',
  business_phone: '',
  business_email: '',
  business_address: '',
  is_active: true,
}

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

  return null
}

async function getErrorMessage(response) {
  try {
    const data = await response.json()

    return Object.entries(data)
      .map(([field, errors]) => {
        const explanation = Array.isArray(errors)
          ? errors.join(', ')
          : errors

        return `${field}: ${explanation}`
      })
      .join(' | ') || `Request failed: ${response.status}`
  } catch {
    return `Request failed: ${response.status}`
  }
}

function Vendors() {
  const [vendors, setVendors] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  const [showForm, setShowForm] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formData, setFormData] = useState(emptyForm)

  const [searchTerm, setSearchTerm] = useState('')
  const [selectedVendor, setSelectedVendor] = useState(null)
  const [editingVendor, setEditingVendor] = useState(null)
  const [editData, setEditData] = useState({})
  const [updatingId, setUpdatingId] = useState(null)

  const fetchVendors = async () => {
    try {
      setLoading(true)
      setError('')

      const response = await fetch(API_URL, {
        credentials: 'include',
        headers: {
          Accept: 'application/json',
        },
      })

      if (!response.ok) {
        throw new Error(await getErrorMessage(response))
      }

      const data = await response.json()
      setVendors(data)
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchVendors()
  }, [])

  const handleChange = (event) => {
    const { name, value, type, checked } = event.target

    setFormData((previous) => ({
      ...previous,
      [name]: type === 'checkbox' ? checked : value,
    }))
  }

  const handleSubmit = async (event) => {
    event.preventDefault()

    setSaving(true)
    setMessage('')
    setError('')

    try {
      const csrfToken = getCookie('csrftoken')

      if (!csrfToken) {
        throw new Error(
          'CSRF token not found. Please log in again through Django.'
        )
      }

      const response = await fetch(API_URL, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-CSRFToken': csrfToken,
        },
        body: JSON.stringify(formData),
      })

      if (!response.ok) {
        throw new Error(await getErrorMessage(response))
      }

      setFormData(emptyForm)
      setShowForm(false)
      setMessage('Vendor registered successfully!')
      await fetchVendors()
    } catch (err) {
      setError(err.message)
    } finally {
      setSaving(false)
    }
  }

  const openEditForm = (vendor) => {
    setEditingVendor(vendor)

    setEditData({
      business_name: vendor.business_name || '',
      business_phone: vendor.business_phone || '',
      business_email: vendor.business_email || '',
      business_address: vendor.business_address || '',
      is_active: vendor.is_active,
    })

    setSelectedVendor(null)
    setError('')
    setMessage('')
  }

  const handleEditChange = (event) => {
    const { name, value, type, checked } = event.target

    setEditData((previous) => ({
      ...previous,
      [name]: type === 'checkbox' ? checked : value,
    }))
  }

  const handleEditSubmit = async (event) => {
    event.preventDefault()

    if (!editingVendor) return

    setUpdatingId(editingVendor.id)
    setError('')
    setMessage('')

    try {
      const csrfToken = getCookie('csrftoken')

      if (!csrfToken) {
        throw new Error('CSRF token not found. Please log in again.')
      }

      const response = await fetch(
        `${API_URL}${editingVendor.id}/`,
        {
          method: 'PATCH',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            'X-CSRFToken': csrfToken,
          },
          body: JSON.stringify(editData),
        }
      )

      if (!response.ok) {
        throw new Error(await getErrorMessage(response))
      }

      setEditingVendor(null)
      setMessage('Vendor information updated successfully!')
      await fetchVendors()
    } catch (err) {
      setError(err.message)
    } finally {
      setUpdatingId(null)
    }
  }

  const toggleVendorStatus = async (vendor) => {
    const action = vendor.is_active ? 'deactivate' : 'activate'

    const confirmed = window.confirm(
      `Are you sure you want to ${action} ${vendor.business_name}?`
    )

    if (!confirmed) return

    setUpdatingId(vendor.id)
    setError('')
    setMessage('')

    try {
      const csrfToken = getCookie('csrftoken')

      if (!csrfToken) {
        throw new Error('CSRF token not found. Please log in again.')
      }

      const response = await fetch(`${API_URL}${vendor.id}/`, {
        method: 'PATCH',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-CSRFToken': csrfToken,
        },
        body: JSON.stringify({
          is_active: !vendor.is_active,
        }),
      })

      if (!response.ok) {
        throw new Error(await getErrorMessage(response))
      }

      setMessage(
        `${vendor.business_name} has been ${action}d successfully.`
      )

      await fetchVendors()
    } catch (err) {
      setError(err.message)
    } finally {
      setUpdatingId(null)
    }
  }

  const activeVendors = vendors.filter(
    (vendor) => vendor.is_active
  ).length

  const filteredVendors = vendors.filter((vendor) => {
    const search = searchTerm.toLowerCase()

    return (
      vendor.business_name?.toLowerCase().includes(search) ||
      vendor.business_phone?.toLowerCase().includes(search) ||
      vendor.business_email?.toLowerCase().includes(search) ||
      vendor.account_username?.toLowerCase().includes(search)
    )
  })

  return (
    <div className="vendors-page">

      {/* PAGE INTRODUCTION */}

      <div className="page-intro">
        <div>
          <h2>Vendor Management</h2>
          <p>Manage businesses registered with ShelfSpace.</p>
        </div>

        <button
          className="primary-button"
          onClick={() => {
            setShowForm(true)
            setEditingVendor(null)
            setSelectedVendor(null)
            setError('')
            setMessage('')
          }}
        >
          + Register Vendor
        </button>
      </div>

      {/* MESSAGES */}

      {message && (
        <p className="form-message" style={{ color: 'green' }}>
          {message}
        </p>
      )}

      {error && (
        <p className="form-message" role="alert" style={{ color: 'red' }}>
          {error}
        </p>
      )}

      {/* SUMMARY CARDS */}

      <div className="vendors-summary">
        <div className="stat-card">
          <div className="stat-top">
            <span>Total Vendors</span>
            <div className="stat-icon">♙</div>
          </div>
          <h3>{vendors.length}</h3>
          <p>Registered businesses</p>
        </div>

        <div className="stat-card">
          <div className="stat-top">
            <span>Active Vendors</span>
            <div className="stat-icon">✓</div>
          </div>
          <h3>{activeVendors}</h3>
          <p>Currently active</p>
        </div>
      </div>

      {/* REGISTRATION FORM */}

      {showForm && (
        <section className="panel vendor-form-panel">
          <div className="panel-heading">
            <div>
              <h3>Register New Vendor</h3>
              <p>Create a vendor login account and business profile.</p>
            </div>
          </div>

          <form className="vendor-form" onSubmit={handleSubmit}>
            <div className="form-group">
              <label htmlFor="username">Username *</label>
              <input
                id="username"
                name="username"
                value={formData.username}
                onChange={handleChange}
                required
              />
            </div>

            <div className="form-group">
              <label htmlFor="password">Password *</label>
              <input
                id="password"
                name="password"
                type="password"
                value={formData.password}
                onChange={handleChange}
                minLength={8}
                required
              />
            </div>

            <div className="form-group">
              <label htmlFor="business_name">Business name *</label>
              <input
                id="business_name"
                name="business_name"
                value={formData.business_name}
                onChange={handleChange}
                maxLength={150}
                required
              />
            </div>

            <div className="form-group">
              <label htmlFor="business_phone">Business phone *</label>
              <input
                id="business_phone"
                name="business_phone"
                type="tel"
                value={formData.business_phone}
                onChange={handleChange}
                maxLength={15}
                required
              />
            </div>

            <div className="form-group">
              <label htmlFor="business_email">Business email</label>
              <input
                id="business_email"
                name="business_email"
                type="email"
                value={formData.business_email}
                onChange={handleChange}
              />
            </div>

            <div className="form-group">
              <label htmlFor="business_address">Business address</label>
              <input
                id="business_address"
                name="business_address"
                value={formData.business_address}
                onChange={handleChange}
                maxLength={255}
              />
            </div>

            <div className="form-group full-width">
              <label>
                <input
                  type="checkbox"
                  name="is_active"
                  checked={formData.is_active}
                  onChange={handleChange}
                />
                {' '}Vendor account is active
              </label>
            </div>

            <div className="form-actions">
              <button
                type="button"
                className="secondary-button"
                onClick={() => setShowForm(false)}
                disabled={saving}
              >
                Cancel
              </button>

              <button
                type="submit"
                className="primary-button"
                disabled={saving}
              >
                {saving ? 'Registering...' : 'Register Vendor'}
              </button>
            </div>
          </form>
        </section>
      )}

      {/* VIEW VENDOR DETAILS */}

      {selectedVendor && (
        <section className="panel vendor-details-panel">
          <div className="panel-heading">
            <div>
              <h3>Vendor Details</h3>
              <p>Business account information.</p>
            </div>

            <button
              className="secondary-button"
              onClick={() => setSelectedVendor(null)}
            >
              Close
            </button>
          </div>

          <div className="vendor-details-grid">
            <div>
              <span>Business name</span>
              <strong>{selectedVendor.business_name}</strong>
            </div>

            <div>
              <span>Account username</span>
              <strong>{selectedVendor.account_username || 'Not available'}</strong>
            </div>

            <div>
              <span>Phone number</span>
              <strong>{selectedVendor.business_phone}</strong>
            </div>

            <div>
              <span>Email address</span>
              <strong>{selectedVendor.business_email || 'Not provided'}</strong>
            </div>

            <div>
              <span>Business address</span>
              <strong>{selectedVendor.business_address || 'Not provided'}</strong>
            </div>

            <div>
              <span>Account status</span>
              <strong>
                {selectedVendor.is_active ? 'Active' : 'Inactive'}
              </strong>
            </div>

            <div>
              <span>Registration date</span>
              <strong>
                {new Date(selectedVendor.created_at).toLocaleDateString()}
              </strong>
            </div>
          </div>

          <div className="form-actions">
            <button
              className="primary-button"
              onClick={() => openEditForm(selectedVendor)}
            >
              Edit Vendor
            </button>
          </div>
        </section>
      )}

      {/* EDIT VENDOR */}

      {editingVendor && (
        <section className="panel vendor-form-panel">
          <div className="panel-heading">
            <div>
              <h3>Edit Vendor</h3>
              <p>Update {editingVendor.business_name}.</p>
            </div>
          </div>

          <form className="vendor-form" onSubmit={handleEditSubmit}>
            <div className="form-group">
              <label>Account username</label>
              <input
                value={editingVendor.account_username || ''}
                disabled
              />
            </div>

            <div className="form-group">
              <label htmlFor="edit_business_name">Business name *</label>
              <input
                id="edit_business_name"
                name="business_name"
                value={editData.business_name}
                onChange={handleEditChange}
                required
              />
            </div>

            <div className="form-group">
              <label htmlFor="edit_business_phone">Business phone *</label>
              <input
                id="edit_business_phone"
                name="business_phone"
                value={editData.business_phone}
                onChange={handleEditChange}
                required
              />
            </div>

            <div className="form-group">
              <label htmlFor="edit_business_email">Business email</label>
              <input
                id="edit_business_email"
                name="business_email"
                type="email"
                value={editData.business_email}
                onChange={handleEditChange}
              />
            </div>

            <div className="form-group full-width">
              <label htmlFor="edit_business_address">Business address</label>
              <input
                id="edit_business_address"
                name="business_address"
                value={editData.business_address}
                onChange={handleEditChange}
              />
            </div>

            <div className="form-group full-width">
              <label>
                <input
                  type="checkbox"
                  name="is_active"
                  checked={editData.is_active}
                  onChange={handleEditChange}
                />
                {' '}Vendor account is active
              </label>
            </div>

            <div className="form-actions">
              <button
                type="button"
                className="secondary-button"
                onClick={() => setEditingVendor(null)}
                disabled={updatingId !== null}
              >
                Cancel
              </button>

              <button
                type="submit"
                className="primary-button"
                disabled={updatingId !== null}
              >
                {updatingId !== null ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </form>
        </section>
      )}

      {/* REGISTERED VENDORS TABLE */}

      <section className="panel vendors-panel">
        <div className="panel-heading">
          <div>
            <h3>Registered Vendors</h3>
            <p>Business accounts and contact information.</p>
          </div>
        </div>

        <div className="vendor-search">
          <input
            type="search"
            placeholder="Search by business, phone, email or username..."
            value={searchTerm}
            onChange={(event) => setSearchTerm(event.target.value)}
          />
        </div>

        {loading && <p>Loading vendors...</p>}

        {!loading && (
          <div className="table-wrapper">
            <table>
              <thead>
                <tr>
                  <th>BUSINESS NAME</th>
                  <th>USERNAME</th>
                  <th>PHONE</th>
                  <th>EMAIL</th>
                  <th>STATUS</th>
                  <th>ACTIONS</th>
                </tr>
              </thead>

              <tbody>
                {filteredVendors.length > 0 ? (
                  filteredVendors.map((vendor) => (
                    <tr key={vendor.id}>
                      <td className="order-ref">
                        {vendor.business_name}
                      </td>

                      <td>{vendor.account_username || '—'}</td>
                      <td>{vendor.business_phone}</td>
                      <td>{vendor.business_email || '—'}</td>

                      <td>
                        <span
                          className={`status ${
                            vendor.is_active ? 'active' : 'inactive'
                          }`}
                        >
                          {vendor.is_active ? 'Active' : 'Inactive'}
                        </span>
                      </td>

                      <td>
                        <div className="vendor-actions">
                          <button
                            className="text-button"
                            onClick={() => {
                              setSelectedVendor(vendor)
                              setEditingVendor(null)
                              setShowForm(false)
                            }}
                          >
                            View
                          </button>

                          <button
                            className="text-button"
                            onClick={() => openEditForm(vendor)}
                          >
                            Edit
                          </button>

                          <button
                            className="text-button"
                            disabled={updatingId === vendor.id}
                            onClick={() => toggleVendorStatus(vendor)}
                          >
                            {updatingId === vendor.id
                              ? 'Updating...'
                              : vendor.is_active
                                ? 'Deactivate'
                                : 'Activate'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan="6">
                      No matching vendors found.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </section>

    </div>
  )
}

export default Vendors
