import React, { useState, useEffect } from 'react'
import { motion } from 'framer-motion'
import {
  ShoppingCart,
  Search,
  CheckCircle,
  XCircle,
  Truck,
  Package,
  Clock,
  Eye,
  Filter
} from 'lucide-react'
import Sidebar from '../../components/common/Sidebar'
import { SkeletonTable } from '../../components/common/LoadingSkeleton'
import toast from 'react-hot-toast'

const AdminOrders = () => {
  const [loading, setLoading] = useState(true)
  const [orders, setOrders] = useState([])
  const [searchQuery, setSearchQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [selectedOrder, setSelectedOrder] = useState(null)

  useEffect(() => {
    setTimeout(() => {
      setOrders([
        { id: 'ORD-4521', retailer: 'Sharma Electronics', date: '2024-01-15', items: 12, total: 45000, status: 'delivered', phone: '+91 98765 43210', address: '123 Main Road, Delhi' },
        { id: 'ORD-4520', retailer: 'Patel Hardware', date: '2024-01-12', items: 8, total: 32500, status: 'dispatched', phone: '+91 98765 43211', address: '456 Market Street, Mumbai' },
        { id: 'ORD-4519', retailer: 'Kumar Electricals', date: '2024-01-10', items: 15, total: 67200, status: 'pending', phone: '+91 98765 43212', address: '789 Industrial Area, Bangalore' },
        { id: 'ORD-4518', retailer: 'Singh Traders', date: '2024-01-08', items: 6, total: 23400, status: 'confirmed', phone: '+91 98765 43213', address: '321 Commerce Lane, Chennai' },
        { id: 'ORD-4517', retailer: 'Gupta Enterprises', date: '2024-01-05', items: 20, total: 89000, status: 'delivered', phone: '+91 98765 43214', address: '654 Business Park, Pune' },
        { id: 'ORD-4516', retailer: 'Reddy Stores', date: '2024-01-03', items: 4, total: 18500, status: 'rejected', phone: '+91 98765 43215', address: '987 Retail Hub, Hyderabad' },
        { id: 'ORD-4515', retailer: 'Mehta Suppliers', date: '2024-01-01', items: 10, total: 45600, status: 'delivered', phone: '+91 98765 43216', address: '147 Wholesale Market, Ahmedabad' },
        { id: 'ORD-4514', retailer: 'Joshi Electronics', date: '2023-12-28', items: 7, total: 31200, status: 'pending', phone: '+91 98765 43217', address: '258 Electronics Zone, Jaipur' },
        { id: 'ORD-4513', retailer: 'Agarwal Hardware', date: '2023-12-25', items: 18, total: 76500, status: 'dispatched', phone: '+91 98765 43218', address: '369 Hardware Street, Kolkata' },
        { id: 'ORD-4512', retailer: 'Verma Traders', date: '2023-12-22', items: 5, total: 19800, status: 'confirmed', phone: '+91 98765 43219', address: '741 Trade Center, Lucknow' },
      ])
      setLoading(false)
    }, 1000)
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

  const getStatusIcon = (status) => {
    const icons = {
      pending: Clock,
      confirmed: CheckCircle,
      dispatched: Truck,
      delivered: Package,
      rejected: XCircle
    }
    return icons[status]
  }

  const updateOrderStatus = (orderId, newStatus) => {
    setOrders(prev => prev.map(order => 
      order.id === orderId ? { ...order, status: newStatus } : order
    ))
    toast.success(`Order ${orderId} marked as ${newStatus}`)
    setSelectedOrder(null)
  }

  const filteredOrders = orders.filter(order => {
    const matchesSearch = order.id.toLowerCase().includes(searchQuery.toLowerCase()) ||
      order.retailer.toLowerCase().includes(searchQuery.toLowerCase())
    const matchesStatus = statusFilter === 'all' || order.status === statusFilter
    return matchesSearch && matchesStatus
  })

  const statusCounts = {
    all: orders.length,
    pending: orders.filter(o => o.status === 'pending').length,
    confirmed: orders.filter(o => o.status === 'confirmed').length,
    dispatched: orders.filter(o => o.status === 'dispatched').length,
    delivered: orders.filter(o => o.status === 'delivered').length,
    rejected: orders.filter(o => o.status === 'rejected').length,
  }

  return (
    <div className="min-h-screen bg-primary-black">
      <Sidebar role="admin" />
      <div className="ml-64 pt-16">
        <div className="p-6 max-w-7xl mx-auto">
          <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }} className="mb-8">
            <h1 className="text-2xl font-bold text-white">Orders Management</h1>
            <p className="text-text-secondary mt-1">Manage and process retailer orders</p>
          </motion.div>

          {/* Status Tabs */}
          <div className="flex flex-wrap gap-2 mb-6">
            {['all', 'pending', 'confirmed', 'dispatched', 'delivered', 'rejected'].map(status => (
              <button
                key={status}
                onClick={() => setStatusFilter(status)}
                className={`px-4 py-2 rounded-lg text-sm font-medium transition-all capitalize ${
                  statusFilter === status
                    ? 'bg-accent-gold text-primary-black'
                    : 'bg-primary-dark text-text-secondary hover:text-white border border-primary-gray'
                }`}
              >
                {status} ({statusCounts[status]})
              </button>
            ))}
          </div>

          <div className="flex flex-wrap gap-4 mb-6">
            <div className="flex-1 min-w-[300px] relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-text-muted" />
              <input type="text" placeholder="Search orders..." value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} className="input-field pl-10" />
            </div>
          </div>

          {loading ? (
            <SkeletonTable rows={10} />
          ) : (
            <div className="card overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead>
                    <tr>
                      <th className="table-header">Order ID</th>
                      <th className="table-header">Retailer</th>
                      <th className="table-header">Date</th>
                      <th className="table-header">Items</th>
                      <th className="table-header">Total</th>
                      <th className="table-header">Status</th>
                      <th className="table-header">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredOrders.map((order) => (
                      <tr key={order.id} className="table-row">
                        <td className="table-cell text-sm font-medium">{order.id}</td>
                        <td className="table-cell text-sm">{order.retailer}</td>
                        <td className="table-cell text-sm text-text-secondary">{order.date}</td>
                        <td className="table-cell text-sm">{order.items}</td>
                        <td className="table-cell text-sm font-medium">₹{order.total.toLocaleString()}</td>
                        <td className="table-cell">{getStatusBadge(order.status)}</td>
                        <td className="table-cell">
                          <div className="flex items-center gap-2">
                            <button onClick={() => setSelectedOrder(order)} className="p-2 text-text-muted hover:text-accent-gold transition-colors">
                              <Eye className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {filteredOrders.length === 0 && (
                <div className="text-center py-12">
                  <ShoppingCart className="w-12 h-12 text-text-muted mx-auto mb-3" />
                  <p className="text-text-secondary">No orders found</p>
                </div>
              )}
            </div>
          )}

          {/* Order Detail Modal */}
          {selectedOrder && (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-center justify-center p-4" onClick={() => setSelectedOrder(null)}>
              <motion.div initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="bg-primary-dark border border-primary-gray rounded-xl max-w-lg w-full" onClick={(e) => e.stopPropagation()}>
                <div className="p-6 border-b border-primary-gray/30">
                  <div className="flex items-center justify-between">
                    <div>
                      <h2 className="text-xl font-bold text-white">{selectedOrder.id}</h2>
                      <p className="text-text-muted text-sm">{selectedOrder.retailer}</p>
                    </div>
                    {getStatusBadge(selectedOrder.status)}
                  </div>
                </div>
                <div className="p-6 space-y-4">
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <p className="text-text-muted text-xs">Phone</p>
                      <p className="text-white text-sm">{selectedOrder.phone}</p>
                    </div>
                    <div>
                      <p className="text-text-muted text-xs">Date</p>
                      <p className="text-white text-sm">{selectedOrder.date}</p>
                    </div>
                  </div>
                  <div>
                    <p className="text-text-muted text-xs">Address</p>
                    <p className="text-white text-sm">{selectedOrder.address}</p>
                  </div>
                  <div className="border-t border-primary-gray/30 pt-4">
                    <div className="flex justify-between text-white font-bold">
                      <span>Total Amount</span>
                      <span>₹{selectedOrder.total.toLocaleString()}</span>
                    </div>
                  </div>

                  {selectedOrder.status === 'pending' && (
                    <div className="flex gap-3 pt-4">
                      <button onClick={() => updateOrderStatus(selectedOrder.id, 'confirmed')} className="flex-1 btn-primary py-2 flex items-center justify-center gap-2">
                        <CheckCircle className="w-4 h-4" /> Confirm
                      </button>
                      <button onClick={() => updateOrderStatus(selectedOrder.id, 'rejected')} className="flex-1 bg-status-error/10 text-status-error border border-status-error/30 py-2 rounded-lg hover:bg-status-error/20 transition-colors flex items-center justify-center gap-2">
                        <XCircle className="w-4 h-4" /> Reject
                      </button>
                    </div>
                  )}
                  {selectedOrder.status === 'confirmed' && (
                    <button onClick={() => updateOrderStatus(selectedOrder.id, 'dispatched')} className="w-full btn-primary py-2 flex items-center justify-center gap-2">
                      <Truck className="w-4 h-4" /> Mark as Dispatched
                    </button>
                  )}
                  {selectedOrder.status === 'dispatched' && (
                    <button onClick={() => updateOrderStatus(selectedOrder.id, 'delivered')} className="w-full btn-primary py-2 flex items-center justify-center gap-2">
                      <Package className="w-4 h-4" /> Mark as Delivered
                    </button>
                  )}
                </div>
              </motion.div>
            </motion.div>
          )}
        </div>
      </div>
    </div>
  )
}

export default AdminOrders
