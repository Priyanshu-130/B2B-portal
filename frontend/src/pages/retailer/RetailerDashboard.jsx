import React, { useState, useEffect } from 'react'
import { motion } from 'framer-motion'
import {
  ShoppingCart,
  Package,
  TrendingUp,
  Clock,
  ArrowRight,
  Zap
} from 'lucide-react'
import StatCard from '../../components/common/StatCard'
import Sidebar from '../../components/common/Sidebar'
import { SkeletonCard, SkeletonTable } from '../../components/common/LoadingSkeleton'

const RetailerDashboard = () => {
  const [loading, setLoading] = useState(true)
  const [stats, setStats] = useState(null)
  const [recentOrders, setRecentOrders] = useState([])
  const [frequentItems, setFrequentItems] = useState([])

  useEffect(() => {
    // Simulate API call
    setTimeout(() => {
      setStats({
        totalOrders: 48,
        pendingOrders: 5,
        totalSpent: '12.5L',
        cartItems: 8
      })
      setRecentOrders([
        { id: 'ORD-4521', date: '2024-01-15', items: 12, total: '45,000', status: 'delivered' },
        { id: 'ORD-4520', date: '2024-01-12', items: 8, total: '32,500', status: 'dispatched' },
        { id: 'ORD-4519', date: '2024-01-10', items: 15, total: '67,200', status: 'pending' },
        { id: 'ORD-4518', date: '2024-01-08', items: 6, total: '23,400', status: 'confirmed' },
        { id: 'ORD-4517', date: '2024-01-05', items: 20, total: '89,000', status: 'delivered' },
      ])
      setFrequentItems([
        { name: 'V-Guard Inverter Battery 150Ah', category: 'Inverter Batteries', orders: 24 },
        { name: 'V-Guard Ceiling Fan 1200mm', category: 'Ceiling Fans', orders: 18 },
        { name: 'V-Guard Stabilizer 4KVA', category: 'Stabilizers', orders: 15 },
        { name: 'V-Guard Cooler 70L', category: 'Coolers', orders: 12 },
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

  return (
    <div className="min-h-screen bg-primary-black">
      <Sidebar role="retailer" />
      <div className="ml-64 pt-16">
        <div className="p-6 max-w-7xl mx-auto">
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            className="mb-8"
          >
            <h1 className="text-2xl font-bold text-white">Retailer Dashboard</h1>
            <p className="text-text-secondary mt-1">Overview of your orders and activity</p>
          </motion.div>

          {loading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 mb-8">
              {[1, 2, 3, 4].map((i) => <SkeletonCard key={i} />)}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 mb-8">
              <StatCard
                title="Total Orders"
                value={stats.totalOrders}
                icon={ShoppingCart}
                trend="15%"
                trendUp={true}
                color="gold"
              />
              <StatCard
                title="Pending Orders"
                value={stats.pendingOrders}
                icon={Clock}
                color="orange"
              />
              <StatCard
                title="Total Spent"
                value={`₹${stats.totalSpent}`}
                icon={TrendingUp}
                trend="23%"
                trendUp={true}
                color="green"
              />
              <StatCard
                title="Cart Items"
                value={stats.cartItems}
                icon={Package}
                color="blue"
              />
            </div>
          )}

          <div className="grid lg:grid-cols-3 gap-6">
            {/* Recent Orders */}
            <div className="lg:col-span-2">
              <div className="card">
                <div className="flex items-center justify-between mb-6">
                  <h2 className="text-lg font-semibold text-white">Recent Orders</h2>
                  <a href="/retailer/orders" className="text-accent-gold text-sm flex items-center gap-1 hover:text-accent-deepgold">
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
                          <th className="table-header">Date</th>
                          <th className="table-header">Items</th>
                          <th className="table-header">Total</th>
                          <th className="table-header">Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {recentOrders.map((order) => (
                          <tr key={order.id} className="table-row">
                            <td className="table-cell text-sm font-medium">{order.id}</td>
                            <td className="table-cell text-sm text-text-secondary">{order.date}</td>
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

            {/* Frequently Ordered */}
            <div>
              <div className="card">
                <h2 className="text-lg font-semibold text-white mb-6">Frequently Ordered</h2>
                {loading ? (
                  <div className="space-y-4">
                    {[1, 2, 3, 4].map((i) => (
                      <div key={i} className="h-16 bg-primary-gray rounded animate-pulse"></div>
                    ))}
                  </div>
                ) : (
                  <div className="space-y-4">
                    {frequentItems.map((item, i) => (
                      <motion.div
                        key={i}
                        initial={{ opacity: 0, x: 20 }}
                        animate={{ opacity: 1, x: 0 }}
                        transition={{ delay: i * 0.1 }}
                        className="flex items-center gap-3 p-3 bg-primary-black rounded-lg hover:bg-primary-gray/50 transition-colors cursor-pointer"
                      >
                        <div className="w-10 h-10 bg-accent-gold/10 rounded-lg flex items-center justify-center flex-shrink-0">
                          <Zap className="w-5 h-5 text-accent-gold" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-white text-sm font-medium truncate">{item.name}</p>
                          <p className="text-text-muted text-xs">{item.category}</p>
                        </div>
                        <div className="text-right">
                          <p className="text-accent-gold text-sm font-medium">{item.orders}x</p>
                          <p className="text-text-muted text-xs">ordered</p>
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
    </div>
  )
}

export default RetailerDashboard
