import React, { useState, useEffect } from 'react'
import { motion } from 'framer-motion'
import {
  ShoppingCart,
  Package,
  TrendingUp,
  Users,
  AlertTriangle,
  ArrowRight,
  DollarSign,
  Activity
} from 'lucide-react'
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell
} from 'recharts'
import StatCard from '../../components/common/StatCard'
import Sidebar from '../../components/common/Sidebar'
import { SkeletonCard, SkeletonTable } from '../../components/common/LoadingSkeleton'

const AdminDashboard = () => {
  const [loading, setLoading] = useState(true)
  const [stats, setStats] = useState(null)
  const [recentOrders, setRecentOrders] = useState([])
  const [lowStockProducts, setLowStockProducts] = useState([])
  const [topRetailers, setTopRetailers] = useState([])
  const [salesData, setSalesData] = useState([])
  const [categoryData, setCategoryData] = useState([])

  useEffect(() => {
    setTimeout(() => {
      setStats({
        totalOrders: 1284,
        pendingOrders: 23,
        totalRevenue: '2.4Cr',
        totalRetailers: 156,
        lowStockCount: 8,
        monthlyGrowth: '+18%'
      })

      setRecentOrders([
        { id: 'ORD-4521', retailer: 'Sharma Electronics', items: 12, total: '45,000', status: 'delivered', date: '2024-01-15' },
        { id: 'ORD-4520', retailer: 'Patel Hardware', items: 8, total: '32,500', status: 'dispatched', date: '2024-01-12' },
        { id: 'ORD-4519', retailer: 'Kumar Electricals', items: 15, total: '67,200', status: 'pending', date: '2024-01-10' },
        { id: 'ORD-4518', retailer: 'Singh Traders', items: 6, total: '23,400', status: 'confirmed', date: '2024-01-08' },
        { id: 'ORD-4517', retailer: 'Gupta Enterprises', items: 20, total: '89,000', status: 'delivered', date: '2024-01-05' },
      ])

      setLowStockProducts([
        { name: 'V-Guard Ceiling Fan 1200mm', stock: 8, threshold: 25 },
        { name: 'V-Guard Cooler 70L', stock: 5, threshold: 15 },
        { name: 'V-Guard UPS 2KVA', stock: 3, threshold: 10 },
        { name: 'V-Guard Water Heater 25L', stock: 6, threshold: 20 },
      ])

      setTopRetailers([
        { name: 'Sharma Electronics', orders: 48, revenue: '18.5L' },
        { name: 'Kumar Electricals', orders: 42, revenue: '15.2L' },
        { name: 'Patel Hardware', orders: 38, revenue: '12.8L' },
        { name: 'Gupta Enterprises', orders: 35, revenue: '11.5L' },
        { name: 'Singh Traders', orders: 28, revenue: '9.3L' },
      ])

      setSalesData([
        { month: 'Jan', sales: 1800000, orders: 120 },
        { month: 'Feb', sales: 2200000, orders: 145 },
        { month: 'Mar', sales: 1950000, orders: 132 },
        { month: 'Apr', sales: 2500000, orders: 168 },
        { month: 'May', sales: 2800000, orders: 185 },
        { month: 'Jun', sales: 3100000, orders: 210 },
        { month: 'Jul', sales: 2900000, orders: 195 },
        { month: 'Aug', sales: 3400000, orders: 225 },
        { month: 'Sep', sales: 3200000, orders: 215 },
        { month: 'Oct', sales: 3600000, orders: 240 },
        { month: 'Nov', sales: 3800000, orders: 255 },
        { month: 'Dec', sales: 4200000, orders: 280 },
      ])

      setCategoryData([
        { name: 'Inverter Batteries', value: 35 },
        { name: 'Ceiling Fans', value: 25 },
        { name: 'Stabilizers', value: 15 },
        { name: 'Wires & Cables', value: 10 },
        { name: 'Coolers', value: 8 },
        { name: 'Others', value: 7 },
      ])

      setLoading(false)
    }, 1500)
  }, [])

  const getStatusBadge = (status) => {
    const classes = {
      pending: 'badge-pending',
      confirmed: 'badge-confirmed',
      dispatched: 'badge-dispatched',
      delivered: 'badge-delivered',
      rejected: 'badge-rejected'
    }
    return <span className={`badge ${classes[status]}`}>{status.charAt(0).toUpperCase() + status.slice(1)}</span>
  }

  const COLORS = ['#F4B400', '#4CAF50', '#2196F3', '#FF9800', '#9C27B0', '#757575']

  const formatCurrency = (value) => {
    if (value >= 100000) {
      return `₹${(value / 100000).toFixed(1)}L`
    }
    return `₹${value.toLocaleString()}`
  }

  return (
    <div className="min-h-screen bg-primary-black">
      <Sidebar role="admin" />
      <div className="ml-64 pt-16">
        <div className="p-6 max-w-7xl mx-auto">
          <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }} className="mb-8">
            <h1 className="text-2xl font-bold text-white">Admin Dashboard</h1>
            <p className="text-text-secondary mt-1">Overview of your wholesale business</p>
          </motion.div>

          {loading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 mb-8">
              {[1, 2, 3, 4, 5, 6].map((i) => <SkeletonCard key={i} />)}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 mb-8">
              <StatCard title="Total Orders" value={stats.totalOrders} icon={ShoppingCart} trend="12%" trendUp={true} color="gold" />
              <StatCard title="Pending Orders" value={stats.pendingOrders} icon={Activity} color="orange" />
              <StatCard title="Total Revenue" value={`₹${stats.totalRevenue}`} icon={DollarSign} trend="18%" trendUp={true} color="green" />
              <StatCard title="Total Retailers" value={stats.totalRetailers} icon={Users} trend="8%" trendUp={true} color="blue" />
            </div>
          )}

          <div className="grid lg:grid-cols-3 gap-6 mb-8">
            {/* Sales Chart */}
            <div className="lg:col-span-2 card">
              <div className="flex items-center justify-between mb-6">
                <h2 className="text-lg font-semibold text-white">Monthly Sales</h2>
                <select className="input-field w-32 py-1 text-sm">
                  <option>2024</option>
                  <option>2023</option>
                </select>
              </div>
              {loading ? (
                <div className="h-80 bg-primary-gray rounded animate-pulse"></div>
              ) : (
                <ResponsiveContainer width="100%" height={320}>
                  <AreaChart data={salesData}>
                    <defs>
                      <linearGradient id="salesGradient" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#F4B400" stopOpacity={0.3} />
                        <stop offset="95%" stopColor="#F4B400" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#2A2A2A" />
                    <XAxis dataKey="month" stroke="#757575" fontSize={12} />
                    <YAxis stroke="#757575" fontSize={12} tickFormatter={formatCurrency} />
                    <Tooltip
                      contentStyle={{ backgroundColor: '#1A1A1A', border: '1px solid #2A2A2A', borderRadius: '8px' }}
                      labelStyle={{ color: '#FFFFFF' }}
                      formatter={(value) => [formatCurrency(value), 'Sales']}
                    />
                    <Area type="monotone" dataKey="sales" stroke="#F4B400" strokeWidth={2} fill="url(#salesGradient)" />
                  </AreaChart>
                </ResponsiveContainer>
              )}
            </div>

            {/* Category Distribution */}
            <div className="card">
              <h2 className="text-lg font-semibold text-white mb-6">Sales by Category</h2>
              {loading ? (
                <div className="h-64 bg-primary-gray rounded animate-pulse"></div>
              ) : (
                <ResponsiveContainer width="100%" height={250}>
                  <PieChart>
                    <Pie
                      data={categoryData}
                      cx="50%"
                      cy="50%"
                      innerRadius={60}
                      outerRadius={90}
                      paddingAngle={4}
                      dataKey="value"
                    >
                      {categoryData.map((entry, index) => (
                        <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={{ backgroundColor: '#1A1A1A', border: '1px solid #2A2A2A', borderRadius: '8px' }}
                      formatter={(value) => [`${value}%`, 'Share']}
                    />
                  </PieChart>
                </ResponsiveContainer>
              )}
              <div className="mt-4 space-y-2">
                {categoryData.map((cat, i) => (
                  <div key={i} className="flex items-center justify-between text-sm">
                    <div className="flex items-center gap-2">
                      <div className="w-3 h-3 rounded-full" style={{ backgroundColor: COLORS[i] }}></div>
                      <span className="text-text-secondary">{cat.name}</span>
                    </div>
                    <span className="text-white font-medium">{cat.value}%</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="grid lg:grid-cols-3 gap-6">
            {/* Recent Orders */}
            <div className="lg:col-span-2">
              <div className="card">
                <div className="flex items-center justify-between mb-6">
                  <h2 className="text-lg font-semibold text-white">Recent Orders</h2>
                  <a href="/admin/orders" className="text-accent-gold text-sm flex items-center gap-1 hover:text-accent-deepgold">
                    View All <ArrowRight className="w-4 h-4" />
                  </a>
                </div>
                {loading ? (
                  <SkeletonTable rows={5} />
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full">
                      <thead>
                        <tr>
                          <th className="table-header">Order ID</th>
                          <th className="table-header">Retailer</th>
                          <th className="table-header">Items</th>
                          <th className="table-header">Total</th>
                          <th className="table-header">Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {recentOrders.map((order) => (
                          <tr key={order.id} className="table-row">
                            <td className="table-cell text-sm font-medium">{order.id}</td>
                            <td className="table-cell text-sm">{order.retailer}</td>
                            <td className="table-cell text-sm">{order.items}</td>
                            <td className="table-cell text-sm font-medium">₹{order.total}</td>
                            <td className="table-cell">{getStatusBadge(order.status)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>

            {/* Side Panel */}
            <div className="space-y-6">
              {/* Low Stock Alert */}
              <div className="card">
                <div className="flex items-center gap-2 mb-4">
                  <AlertTriangle className="w-5 h-5 text-status-error" />
                  <h2 className="text-lg font-semibold text-white">Low Stock Alert</h2>
                </div>
                {loading ? (
                  <div className="space-y-3">
                    {[1, 2, 3, 4].map((i) => (
                      <div key={i} className="h-12 bg-primary-gray rounded animate-pulse"></div>
                    ))}
                  </div>
                ) : (
                  <div className="space-y-3">
                    {lowStockProducts.map((product, i) => (
                      <motion.div
                        key={i}
                        initial={{ opacity: 0, x: 20 }}
                        animate={{ opacity: 1, x: 0 }}
                        transition={{ delay: i * 0.1 }}
                        className="flex items-center justify-between p-3 bg-primary-black rounded-lg"
                      >
                        <div>
                          <p className="text-white text-sm font-medium">{product.name}</p>
                          <p className="text-text-muted text-xs">Threshold: {product.threshold}</p>
                        </div>
                        <div className="text-right">
                          <p className="text-status-error font-bold">{product.stock}</p>
                          <p className="text-text-muted text-xs">units left</p>
                        </div>
                      </motion.div>
                    ))}
                  </div>
                )}
                <a href="/admin/inventory" className="mt-4 text-accent-gold text-sm flex items-center gap-1 hover:text-accent-deepgold">
                  Manage Inventory <ArrowRight className="w-4 h-4" />
                </a>
              </div>

              {/* Top Retailers */}
              <div className="card">
                <h2 className="text-lg font-semibold text-white mb-4">Top Retailers</h2>
                {loading ? (
                  <div className="space-y-3">
                    {[1, 2, 3, 4, 5].map((i) => (
                      <div key={i} className="h-12 bg-primary-gray rounded animate-pulse"></div>
                    ))}
                  </div>
                ) : (
                  <div className="space-y-3">
                    {topRetailers.map((retailer, i) => (
                      <motion.div
                        key={i}
                        initial={{ opacity: 0, x: 20 }}
                        animate={{ opacity: 1, x: 0 }}
                        transition={{ delay: i * 0.1 }}
                        className="flex items-center justify-between p-3 bg-primary-black rounded-lg"
                      >
                        <div className="flex items-center gap-3">
                          <div className="w-8 h-8 bg-accent-gold/10 rounded-full flex items-center justify-center text-accent-gold font-bold text-sm">
                            {i + 1}
                          </div>
                          <div>
                            <p className="text-white text-sm font-medium">{retailer.name}</p>
                            <p className="text-text-muted text-xs">{retailer.orders} orders</p>
                          </div>
                        </div>
                        <p className="text-accent-gold font-medium text-sm">₹{retailer.revenue}</p>
                      </motion.div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

export default AdminDashboard
