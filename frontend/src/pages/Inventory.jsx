
import { useEffect, useState } from 'react'

const API_URL = 'http://localhost:8000/api/inventory/products/'

function Inventory() {
  const [products, setProducts] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    const fetchProducts = async () => {
      try {
        const response = await fetch(API_URL, {
          credentials: 'include',
          headers: {
            Accept: 'application/json',
          },
        })

        if (!response.ok) {
          throw new Error(`Unable to load products. Error ${response.status}`)
        }

        const data = await response.json()
        setProducts(Array.isArray(data) ? data : data.results || [])
      } catch (err) {
        setError(err.message)
      } finally {
        setLoading(false)
      }
    }

    fetchProducts()
  }, [])

  const totalUnits = products.reduce(
    (total, product) => total + Number(product.quantity || 0),
    0
  )

  const lowStockProducts = products.filter(
    (product) =>
      Number(product.quantity) <= Number(product.low_stock_threshold)
  )

  return (
    <div>
      <div className="page-intro">
        <div>
          <h2>Inventory Management</h2>
          <p>Monitor products, stock levels and vendor inventory.</p>
        </div>
      </div>

      {loading && <p>Loading inventory...</p>}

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
                <span>Total Products</span>
                <div className="stat-icon">▦</div>
              </div>
              <h3>{products.length}</h3>
              <p>Registered products</p>
            </div>

            <div className="stat-card">
              <div className="stat-top">
                <span>Total Stock Units</span>
                <div className="stat-icon">▤</div>
              </div>
              <h3>{totalUnits}</h3>
              <p>Units currently in storage</p>
            </div>

            <div className="stat-card">
              <div className="stat-top">
                <span>Low Stock Products</span>
                <div className="stat-icon">!</div>
              </div>
              <h3>{lowStockProducts.length}</h3>
              <p>Products requiring attention</p>
            </div>
          </div>

          <section className="panel">
            <div className="panel-heading">
              <div>
                <h3>Registered Products</h3>
                <p>Products stored by ShelfSpace vendors.</p>
              </div>
            </div>

            <div className="table-wrapper">
              <table>
                <thead>
                  <tr>
                    <th>PRODUCT</th>
                    <th>SKU</th>
                    <th>VENDOR</th>
                    <th>SHELF</th>
                    <th>QUANTITY</th>
                    <th>SELLING PRICE</th>
                    <th>STATUS</th>
                  </tr>
                </thead>

                <tbody>
                  {products.length > 0 ? (
                    products.map((product) => {
                      const isLowStock =
                        Number(product.quantity) <=
                        Number(product.low_stock_threshold)

                      return (
                        <tr key={product.id}>
                          <td className="order-ref">{product.name}</td>
                          <td>{product.sku}</td>
                          <td>
                            {typeof product.vendor === 'object'
                              ? product.vendor.business_name
                              : `Vendor #${product.vendor}`}
                          </td>
                          <td>
                            {typeof product.shelf === 'object'
                              ? product.shelf.shelf_code
                              : `Shelf #${product.shelf}`}
                          </td>
                          <td>{product.quantity}</td>
                          <td>
                            KSh {Number(product.selling_price).toLocaleString()}
                          </td>
                          <td>
                            <span className="status">
                              {isLowStock ? 'Low Stock' : 'In Stock'}
                            </span>
                          </td>
                        </tr>
                      )
                    })
                  ) : (
                    <tr>
                      <td colSpan="7">No products have been registered yet.</td>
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

export default Inventory
