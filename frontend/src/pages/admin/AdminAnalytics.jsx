import React, { useState, useEffect } from 'react'
import { motion } from 'framer-motion'
import {
  DollarSign,
  Package,
  Users,
  TrendingUp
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
import Sidebar from '../../components/common/Sidebar'

const AdminAnalytics = () => {
  const [loading, setLoading] = useState(true)
  const [timeRange, setTimeRange] = useState('monthly')

  const monthlyData = [
    { period: 'Jan', sales: 1800000, orders: 120, retailers: 45 },
    { period: 'Feb', sales: 2200000, orders: 145, retailers: 48 },
    { period: 'Mar', sales: 1950000, orders: 132, retailers: 52 },
    { period: 'Apr', sales: 2500000, orders: 168, retailers: 55 },
    { period: 'May', sales: 2800000, orders: 185, retailers: 58 },
    { period: 'Jun', sales: 3100000, orders: 210, retailers: 62 },
    { period: 'Jul', sales: 2900000, orders: 195, retailers: 65 },
    { period: 'Aug', sales: 3400000, orders: 225, retailers: 68 },
    { period: 'Sep', sales: 3200000, orders: 215, retailers: 72 },
    { period: 'Oct', sales: 3600000, orders: 240, retailers: 75 },
    { period: 'Nov', sales: 3800000, orders: 255, retailers: 78 },
    { period: 'Dec', sales: 4200000, orders: 280, retailers: 82 },
  ]

  const categoryData = [
    { name: 'Inverter Batteries', value: 35, revenue: 14500000 },
    { name: 'Ceiling Fans', value: 25, revenue: 9800000 },
    { name: 'Stabilizers', value: 15, revenue: 5200000 },
    { name: 'Wires & Cables', value: 10, revenue: 3800000 },
    { name: 'Coolers', value: 8, revenue: 2900000 },
    { name: 'Others', value: 7, revenue: 2400000 },
  ]

  const topProducts = [
    { name: 'V-Guard Inverter Battery 150Ah', sales: 245, revenue: 4532500 },
    { name: 'V-Guard Ceiling Fan 1200mm', sales: 380, revenue: 1216000 },
    { name: 'V-Guard Stabilizer 4KVA', sales: 156, revenue: 1326000 },
    { name: 'V-Guard Cooler 70L', sales: 89, revenue: 1112500 },
    { name: 'V-Guard Water Heater 15L', sales: 124, revenue: 892800 },
  ]

  const COLORS = ['#F4B400', '#4CAF50', '#2196F3', '#FF9800', '#9C27B0', '#757575']

  useEffect(() => {
    setTimeout(() => setLoading(false), 1000)
  }, [])

  const formatCurrency = (value) => {
    if (value >= 100000) return `₹${(value / 100000).toFixed(1)}L`
    return `₹${value.toLocaleString()}`
  }

  return (
    <div className="min-h-screen bg-primary-black">
      <Sidebar role="admin" />
      <div className="ml-64 pt-16">
        <div className="p-6 max-w-7xl mx-auto">
          <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }} className="mb-8">
            <div className="flex items-center justify-between">
              <div>
                <h1 className="text-2xl font-bold text-white">Reports & Analytics</h1>
                <p className="text-text-secondary mt-1">Detailed business performance insights</p>
              </div>
              <select value={timeRange} onChange={(e) => setTimeRange(e.target.value)} className="input-field w-40">
                <option value="monthly">Monthly</option>
                <option value="quarterly">Quarterly</option>
                <option value="yearly">Yearly</option>
              </select>
            </div>
          </motion.div>

          {/* KPI Cards */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 mb-8">
            <div className="card">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-text-muted text-sm">Total Revenue</p>
                  <p className="text-2xl font-bold text-white">₹3.8Cr</p>
                  <p className="text-status-success text-xs mt-1">+18% from last month</p>
                </div>
                <div className="w-12 h-12 bg-accent-gold/10 rounded-lg flex items-center justify-center">
                  <DollarSign className="w-6 h-6 text-accent-gold" />
                </div>
              </div>
            </div>
            <div className="card">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-text-muted text-sm">Total Orders</p>
                  <p className="text-2xl font-bold text-white">2,847</p>
                  <p className="text-status-success text-xs mt-1">+12% from last month</p>
                </div>
                <div className="w-12 h-12 bg-status-info/10 rounded-lg flex items-center justify-center">
                  <Package className="w-6 h-6 text-status-info" />
                </div>
              </div>
            </div>
            <div className="card">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-text-muted text-sm">Avg Order Value</p>
                  <p className="text-2xl font-bold text-white">₹13,400</p>
                  <p className="text-status-success text-xs mt-1">+5% from last month</p>
                </div>
                <div className="w-12 h-12 bg-status-success/10 rounded-lg flex items-center justify-center">
                  <TrendingUp className="w-6 h-6 text-status-success" />
                </div>
              </div>
            </div>
            <div className="card">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-text-muted text-sm">Active Retailers</p>
                  <p className="text-2xl font-bold text-white">156</p>
                  <p className="text-status-success text-xs mt-1">+8 new this month</p>
                </div>
                <div className="w-12 h-12 bg-status-warning/10 rounded-lg flex items-center justify-center">
                  <Users className="w-6 h-6 text-status-warning" />
                </div>
              </div>
            </div>
          </div>

          <div className="grid lg:grid-cols-2 gap-6 mb-8">
            {/* Revenue Chart */}
            <div className="card">
              <h2 className="text-lg font-semibold text-white mb-6">Revenue Trend</h2>
              {loading ? (
                <div className="h-80 bg-primary-gray rounded animate-pulse"></div>
              ) : (
                <ResponsiveContainer width="100%" height={320}>
                  <AreaChart data={monthlyData}>
                    <defs>
                      <linearGradient id="revenueGradient" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#F4B400" stopOpacity={0.3} />
                        <stop offset="95%" stopColor="#F4B400" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#2A2A2A" />
                    <XAxis dataKey="period" stroke="#757575" fontSize={12} />
                    <YAxis stroke="#757575" fontSize={12} tickFormatter={formatCurrency} />
                    <Tooltip contentStyle={{ backgroundColor: '#1A1A1A', border: '1px solid #2A2A2A', borderRadius: '8px' }} formatter={(value) => [formatCurrency(value), 'Revenue']} />
                    <Area type="monotone" dataKey="sales" stroke="#F4B400" strokeWidth={2} fill="url(#revenueGradient)" />
                  </AreaChart>
                </ResponsiveContainer>
              )}
            </div>

            {/* Orders Chart */}
            <div className="card">
              <h2 className="text-lg font-semibold text-white mb-6">Orders Trend</h2>
              {loading ? (
                <div className="h-80 bg-primary-gray rounded animate-pulse"></div>
              ) : (
                <ResponsiveContainer width="100%" height={320}>
                  <BarChart data={monthlyData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#2A2A2A" />
                    <XAxis dataKey="period" stroke="#757575" fontSize={12} />
                    <YAxis stroke="#757575" fontSize={12} />
                    <Tooltip contentStyle={{ backgroundColor: '#1A1A1A', border: '1px solid #2A2A2A', borderRadius: '8px' }} />
                    <Bar dataKey="orders" fill="#F4B400" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </div>
          </div>

          <div className="grid lg:grid-cols-3 gap-6">
            {/* Category Distribution */}
            <div className="card">
              <h2 className="text-lg font-semibold text-white mb-6">Sales by Category</h2>
              {loading ? (
                <div className="h-64 bg-primary-gray rounded animate-pulse"></div>
              ) : (
                <>
                  <ResponsiveContainer width="100%" height={220}>
                    <PieChart>
                      <Pie data={categoryData} cx="50%" cy="50%" innerRadius={50} outerRadius={80} paddingAngle={4} dataKey="value">
                        {categoryData.map((entry, index) => (
                          <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip contentStyle={{ backgroundColor: '#1A1A1A', border: '1px solid #2A2A2A', borderRadius: '8px' }} formatter={(value) => [`${value}%`, 'Share']} />
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="mt-4 space-y-2">
                    {categoryData.map((cat, i) => (
                      <div key={i} className="flex items-center justify-between text-sm">
                        <div className="flex items-center gap-2">
                          <div className="w-3 h-3 rounded-full" style={{ backgroundColor: COLORS[i] }}></div>
                          <span className="text-text-secondary">{cat.name}</span>
                        </div>
                        <span className="text-white font-medium">{formatCurrency(cat.revenue)}</span>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>

            {/* Top Products */}
            <div className="lg:col-span-2 card">
              <h2 className="text-lg font-semibold text-white mb-6">Top Selling Products</h2>
              {loading ? (
                <div className="space-y-3">
                  {[1, 2, 3, 4, 5].map((i) => (
                    <div key={i} className="h-14 bg-primary-gray rounded animate-pulse"></div>
                  ))}
                </div>
              ) : (
                <div className="space-y-3">
                  {topProducts.map((product, i) => (
                    <motion.div
                      key={i}
                      initial={{ opacity: 0, x: -20 }}
                      animate={{ opacity: 1, x: 0 }}
                      transition={{ delay: i * 0.1 }}
                      className="flex items-center justify-between p-4 bg-primary-black rounded-lg"
                    >
                      <div className="flex items-center gap-4">
                        <div className="w-8 h-8 bg-accent-gold/10 rounded-full flex items-center justify-center text-accent-gold font-bold text-sm">
                          {i + 1}
                        </div>
                        <div>
                          <p className="text-white text-sm font-medium">{product.name}</p>
                          <p className="text-text-muted text-xs">{product.sales} units sold</p>
                        </div>
                      </div>
                      <div className="text-right">
                        <p className="text-accent-gold font-medium">{formatCurrency(product.revenue)}</p>
                        <p className="text-text-muted text-xs">revenue</p>
                      </div>
                    </motion.div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

export default AdminAnalytics
