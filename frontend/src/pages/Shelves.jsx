
import { useEffect, useState } from 'react'

const API_URL = 'http://localhost:8000/api/inventory/'

function Shelves() {
  const [shelves, setShelves] = useState([])
  const [allocations, setAllocations] = useState([])
  const [vendors, setVendors] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    async function fetchShelves() {
      try {
        setLoading(true)
        setError('')

        const [shelfResponse, allocationResponse, vendorResponse] =
          await Promise.all([
            fetch(`${API_URL}shelves/`, {
              credentials: 'include',
            }),
            fetch(`${API_URL}shelf-allocations/`, {
              credentials: 'include',
            }),
            fetch(`${API_URL}vendors/`, {
              credentials: 'include',
            }),
          ])

        if (
          !shelfResponse.ok ||
          !allocationResponse.ok ||
          !vendorResponse.ok
        ) {
          throw new Error('Unable to load shelf information.')
        }

        const shelfData = await shelfResponse.json()
        const allocationData = await allocationResponse.json()
        const vendorData = await vendorResponse.json()

        setShelves(shelfData)
        setAllocations(allocationData)
        setVendors(vendorData)
      } catch (err) {
        setError(err.message)
      } finally {
        setLoading(false)
      }
    }

    fetchShelves()
  }, [])

  const getAllocation = (shelfId) => {
    return allocations.find(
      (allocation) =>
        allocation.shelf === shelfId &&
        allocation.allocation_end_date === null
    )
  }

  const getVendorName = (vendorId) => {
    const vendor = vendors.find(
      (item) => item.id === vendorId
    )

    return vendor ? vendor.business_name : 'Unknown vendor'
  }

  const occupiedShelves = shelves.filter(
    (shelf) => getAllocation(shelf.id)
  ).length

  const availableShelves = shelves.filter(
    (shelf) => shelf.is_active && !getAllocation(shelf.id)
  ).length

  return (
    <div>
      <div className="page-intro">
        <div>
          <h2>Shelf Management</h2>
          <p>Manage storage shelves and vendor allocations.</p>
        </div>
      </div>

      {loading && <p>Loading shelves...</p>}

      {error && (
        <p role="alert" style={{ color: 'red' }}>
          {error}
        </p>
      )}

      {!loading && !error && (
        <>
          <div className="stats-grid">
            <div className="stat-card">
              <div className="stat-top">
                <span>Total Shelves</span>
              </div>
              <h3>{shelves.length}</h3>
              <p>Registered shelves</p>
            </div>

            <div className="stat-card">
              <div className="stat-top">
                <span>Occupied Shelves</span>
              </div>
              <h3>{occupiedShelves}</h3>
              <p>Currently allocated</p>
            </div>

            <div className="stat-card">
              <div className="stat-top">
                <span>Available Shelves</span>
              </div>
              <h3>{availableShelves}</h3>
              <p>Available for allocation</p>
            </div>
          </div>

          <section className="panel">
            <div className="panel-heading">
              <div>
                <h3>Registered Shelves</h3>
                <p>Shelf codes and current vendor assignments.</p>
              </div>
            </div>

            <div className="table-wrapper">
              <table>
                <thead>
                  <tr>
                    <th>SHELF CODE</th>
                    <th>DESCRIPTION</th>
                    <th>VENDOR</th>
                    <th>STATUS</th>
                  </tr>
                </thead>

                <tbody>
                  {shelves.length > 0 ? (
                    shelves.map((shelf) => {
                      const allocation = getAllocation(shelf.id)

                      return (
                        <tr key={shelf.id}>
                          <td className="order-ref">
                            {shelf.shelf_code}
                          </td>

                          <td>
                            {shelf.description || '—'}
                          </td>

                          <td>
                            {allocation
                              ? getVendorName(allocation.vendor)
                              : 'Unallocated'}
                          </td>

                          <td>
                            <span className="status">
                              {!shelf.is_active
                                ? 'Inactive'
                                : allocation
                                  ? 'Occupied'
                                  : 'Available'}
                            </span>
                          </td>
                        </tr>
                      )
                    })
                  ) : (
                    <tr>
                      <td colSpan="4">
                        No shelves registered yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  )
}

export default Shelves
