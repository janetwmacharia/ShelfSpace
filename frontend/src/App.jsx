
import { useEffect, useState } from 'react'
import './App.css'

import Login from './pages/Login'
import Vendors from './pages/Vendors'
import Shelves from './pages/Shelves'
import Inventory from './pages/Inventory'
import StockIntake from './pages/StockIntake'
import Orders from './pages/Orders'
import Deliveries from './pages/Deliveries'
import CustomerPickup from './pages/CustomerPickup'
import CourierDispatch from './pages/CourierDispatch'
import RentalManagement from './pages/RentalManagement'
import Finance from './pages/Finance'
import Payments from './pages/Payments'
import Reports from './pages/Reports'
import VendorDashboard from './pages/VendorDashboard'
import RiderDashboard from './pages/RiderDashboard'

const BASE_URL = 'http://localhost:8000'

const navigation = [
  {
    section: 'MAIN MENU',
    items: ['Overview', 'Vendors', 'Shelves', 'Inventory'],
  },
  {
    section: 'OPERATIONS',
    items: [
      'Stock Intake',
      'Orders',
      'Deliveries',
      'Customer Pickup',
      'Courier Dispatches',
    ],
  },
  {
    section: 'FINANCE',
    items: ['Payments', 'Rental Management', 'Finance', 'Reports'],
},
]

function App() {
  const [activePage, setActivePage] = useState('Overview')
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)

  // Authentication states
  const [currentUser, setCurrentUser] = useState(null)
  const [checkingAuth, setCheckingAuth] = useState(true)
  const [loggingOut, setLoggingOut] = useState(false)
  const [logoutError, setLogoutError] = useState('')

  // Dashboard states
  const [dashboardData, setDashboardData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  // Check whether the user is authenticated
  useEffect(() => {
    const checkAuthentication = async () => {
      try {
        const response = await fetch(
          `${BASE_URL}/api/auth/me/`,
          {
            method: 'GET',
            credentials: 'include',
            headers: {
              Accept: 'application/json',
            },
          }
        )

        if (!response.ok) {
          setCurrentUser(null)
          return
        }

        const data = await response.json()
        setCurrentUser(data)

      } catch (err) {
        console.error('Authentication check failed:', err)
        setCurrentUser(null)

      } finally {
        setCheckingAuth(false)
      }
    }

    checkAuthentication()
  }, [])

  // Load dashboard data only for authenticated administrators
  useEffect(() => {
    if (!currentUser || currentUser.role !== 'ADMIN') {
      return
    }

    const fetchDashboard = async () => {
      try {
        setLoading(true)
        setError('')

        const response = await fetch(
          `${BASE_URL}/api/fulfillment/dashboard/`,
          {
            method: 'GET',
            credentials: 'include',
            headers: {
              Accept: 'application/json',
            },
          }
        )

        if (!response.ok) {
          throw new Error(
            `Unable to load dashboard. Error ${response.status}`
          )
        }

        const data = await response.json()
        setDashboardData(data)

      } catch (err) {
        setError(err.message)

      } finally {
        setLoading(false)
      }
    }

    fetchDashboard()
  }, [currentUser])

  // Get CSRF cookie
  const getCookie = (name) => {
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

  // Administrator logout
  const handleLogout = async () => {
    setLoggingOut(true)
    setLogoutError('')

    try {
      await fetch(`${BASE_URL}/api/csrf/`, {
        credentials: 'include',
      })

      const csrfToken = getCookie('csrftoken')

      if (!csrfToken) {
        throw new Error('Unable to obtain security token.')
      }

      const response = await fetch(
        `${BASE_URL}/api/auth/logout/`,
        {
          method: 'POST',
          credentials: 'include',
          headers: {
            'X-CSRFToken': csrfToken,
            Accept: 'application/json',
          },
        }
      )

      if (!response.ok) {
        throw new Error('Unable to log out. Please try again.')
      }

      setCurrentUser(null)
      setDashboardData(null)

      // Return to the ShelfSpace login page
      window.location.href = '/'

    } catch (err) {
      setLogoutError(err.message)
      setLoggingOut(false)
    }
  }

  // Authentication loading screen
  if (checkingAuth) {
    return (
      <div className="login-page">
        <p>Checking your ShelfSpace session...</p>
      </div>
    )
  }

  // Show login page when nobody is authenticated
  if (!currentUser) {
    return <Login />
  }
if (currentUser.role === "VENDOR") {
  return <VendorDashboard />;
}

if (currentUser.role === "RIDER") {
  return <RiderDashboard />;
}
  // Prevent non-administrators from entering management dashboard
  if (currentUser.role !== 'ADMIN') {
    return (
      <div className="login-page">
        <div className="login-card">
          <h2>Access Restricted</h2>
          <p>
            Your account does not have permission to access
            the management dashboard.
          </p>

          <button
            className="login-submit-button"
            onClick={handleLogout}
            disabled={loggingOut}
          >
            {loggingOut ? 'Signing out...' : 'Log Out'}
          </button>
        </div>
      </div>
    )
  }

  // Dashboard data
  const statistics = dashboardData?.statistics

  const stats = statistics
    ? [
        {
          label: 'Total Vendors',
          value: statistics.total_vendors,
          change: 'Registered businesses',
          icon: '♙',
        },
        {
          label: 'Occupied Shelves',
          value: statistics.occupied_shelves,
          change: `Of ${statistics.total_shelves} total shelves`,
          icon: '▦',
        },
        {
          label: 'Monthly Rental',
          value: `KSh ${statistics.monthly_rental.toLocaleString()}`,
          change: 'Expected monthly revenue',
          icon: '◈',
        },
        {
          label: 'Pending Orders',
          value: statistics.pending_orders,
          change: 'Need attention',
          icon: '▤',
        },
      ]
    : []

  const orders = dashboardData?.recent_orders || []
  const lowStockAlerts = dashboardData?.low_stock_alerts || []

  return (
    <div className="app-layout">

      {/* Sidebar */}
      <aside className={`sidebar ${sidebarCollapsed ? 'collapsed' : ''}`}>

        <div className="brand">
          <div className="brand-mark">S</div>

          <div>
            <h2>ShelfSpace</h2>
            <span>BUSINESS MANAGEMENT</span>
          </div>
        </div>

        <div className="sidebar-menu">

          {navigation.map((group) => (
            <div className="nav-group" key={group.section}>

              <p className="nav-heading">
                {group.section}
              </p>

              {group.items.map((item) => (
                <button
                  key={item}
                  className={`nav-link ${
                    activePage === item ? 'active' : ''
                  }`}
                  onClick={() => setActivePage(item)}
                  data-tooltip={sidebarCollapsed ? item : ''}
                >
                  <span className="nav-icon">
  {item === 'Overview' && '⌂'}
  {item === 'Vendors' && '♙'}
  {item === 'Shelves' && '▦'}
  {item === 'Inventory' && '▤'}
  {item === 'Stock Intake' && '↓'}
  {item === 'Orders' && '🛒'}
  {item === 'Deliveries' && '🚚'}
  {item === 'Customer Pickup' && '📦'}
  {item === 'Courier Dispatches' && '✈'}
  {item === 'Payments' && '💳'}
  {item === 'Rental Management' && '🔑'}
  {item === 'Finance' && '💰'}
  {item === 'Reports' && '📊'}
</span>

<span className="nav-label">{item}</span>
                </button>
              ))}

            </div>
          ))}

        </div>

        {/* Sidebar Profile */}
        <div className="sidebar-footer">

          <div className="admin-avatar">
            {currentUser.username.charAt(0).toUpperCase()}
          </div>

          <div>
            <strong>{currentUser.username}</strong>
            <span>Administrator</span>
          </div>

          <span className="more-icon">•••</span>

        </div>
      </aside>

      {/* Main Content */}
      <main className="main-content">

        {/* Topbar */}
        <header className="topbar">
           <button
    className="sidebar-toggle"
    onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
    aria-label="Toggle sidebar"
    title="Toggle sidebar"
  >
    ☰
  </button>

          <div>
            <p className="welcome-label">
              MANAGEMENT PORTAL
            </p>

            <h1>{activePage}</h1>
          </div>

          <div className="topbar-actions">

            <button className="search-button">
              ⌕ <span>Search...</span>
            </button>

            <button className="notification-button">
              ♧
            </button>

            <div className="profile">

              <div className="admin-avatar">
                {currentUser.username.charAt(0).toUpperCase()}
              </div>

              <div>
                <strong>{currentUser.username}</strong>
                <span>Administrator</span>
              </div>

              <button
                className="logout-button"
                onClick={handleLogout}
                disabled={loggingOut}
                title="Log out of ShelfSpace"
              >
                {loggingOut ? 'Logging out...' : 'Log Out'}
                <span>↗</span>
              </button>

            </div>
          </div>
        </header>

        {/* Dashboard Body */}
        <section className="dashboard-body">

          {logoutError && (
            <p className="error-message" role="alert">
              {logoutError}
            </p>
          )}

          {/* Vendors */}
          {activePage === 'Vendors' && (
            <Vendors />
          )}

          {/* Shelves */}
          {activePage === 'Shelves' && (
            <Shelves />
          )}

          {/* Inventory */}
          {activePage === 'Inventory' && (
            <Inventory />
          )}

          {/* Stock Intake */}
          {activePage === 'Stock Intake' && (
            <StockIntake />
          )}

          {/* Orders */}
          {activePage === 'Orders' && (
            <Orders />
          )}

          {/* Deliveries */}
          {activePage === 'Deliveries' && (
            <Deliveries />
          )}

          {/* Customer Pickup */}
          {activePage === 'Customer Pickup' && (
            <CustomerPickup />
          )}

          {/* Courier Dispatches */}
          {activePage === 'Courier Dispatches' && (
            <CourierDispatch />
          )}

          {/* Rental Management */}
          {activePage === 'Rental Management' && (
            <RentalManagement />
          )}

          {/* Finance */}
{activePage === 'Finance' && (
    <Finance />
)}

          {/* Payments */}
{activePage === 'Payments' && (
  <Payments />
)}

         {/* Reports */}
{activePage === 'Reports' && (
  <Reports />
)}

          {/* Overview */}
          {activePage === 'Overview' && (
            <>
              <div className="page-intro">

                <div>
                  <h2>
                    Good morning, Administrator 👋
                  </h2>

                  <p>
                    Here's what's happening across your
                    ShelfSpace business today.
                  </p>
                </div>

                <button className="primary-button">
                  + Add New Vendor
                </button>

              </div>

              {loading && (
                <p>Loading your dashboard data...</p>
              )}

              {error && (
                <p role="alert" style={{ color: 'red' }}>
                  {error}
                </p>
              )}

              {!loading && !error && dashboardData && (
                <>
                  {/* Statistics */}
                  <div className="stats-grid">

                    {stats.map((stat) => (
                      <div
                        className="stat-card"
                        key={stat.label}
                      >

                        <div className="stat-top">
                          <span>{stat.label}</span>
                          <div className="stat-icon">
                            {stat.icon}
                          </div>
                        </div>

                        <h3>{stat.value}</h3>
                        <p>{stat.change}</p>

                      </div>
                    ))}

                  </div>

                  {/* Dashboard Content */}
                  <div className="content-grid">

                    {/* Recent Orders */}
                    <section className="panel orders-panel">

                      <div className="panel-heading">

                        <div>
                          <h3>Recent Orders</h3>
                          <p>
                            Keep track of the latest vendor orders.
                          </p>
                        </div>

                        <button
                          className="text-button"
                          onClick={() => setActivePage('Orders')}
                        >
                          View all →
                        </button>

                      </div>

                      <div className="table-wrapper">

                        <table>
                          <thead>
                            <tr>
                              <th>ORDER REF.</th>
                              <th>VENDOR</th>
                              <th>CUSTOMER</th>
                              <th>FULFILMENT</th>
                              <th>STATUS</th>
                            </tr>
                          </thead>

                          <tbody>

                            {orders.length > 0 ? (
                              orders.map((order) => (
                                <tr key={order.id}>
                                  <td className="order-ref">
                                    {order.reference}
                                  </td>

                                  <td>{order.vendor}</td>
                                  <td>{order.customer}</td>
                                  <td>{order.fulfillment_method}</td>

                                  <td>
                                    <span className="status">
                                      {order.status}
                                    </span>
                                  </td>
                                </tr>
                              ))
                            ) : (
                              <tr>
                                <td colSpan="5">
                                  No orders found.
                                </td>
                              </tr>
                            )}

                          </tbody>
                        </table>

                      </div>
                    </section>

                    {/* Low Stock Alerts */}
                    <section className="panel alerts-panel">

                      <div className="panel-heading">

                        <div>
                          <h3>Low Stock Alerts</h3>
                          <p>
                            Products that need attention.
                          </p>
                        </div>

                        <span className="alert-count">
                          {lowStockAlerts.length}
                        </span>

                      </div>

                      {lowStockAlerts.length > 0 ? (
                        lowStockAlerts.map((product) => (
                          <div
                            className="alert-item"
                            key={product.id}
                          >

                            <div className="alert-symbol">
                              !
                            </div>

                            <div>
                              <strong>{product.name}</strong>
                              <span>
                                {product.vendor} · {product.quantity} items left
                              </span>
                            </div>

                          </div>
                        ))
                      ) : (
                        <p>
                          No low-stock alerts at the moment.
                        </p>
                      )}

                      <button
                        className="text-button"
                        onClick={() => setActivePage('Inventory')}
                      >
                        View inventory →
                      </button>

                    </section>
                  </div>

                  <footer className="dashboard-footer">
                    ShelfSpace Management System
                    <span>•</span>
                    Making business operations simpler.
                  </footer>

                </>
              )}
            </>
          )}

        </section>
      </main>
    </div>
  )
}

export default App
