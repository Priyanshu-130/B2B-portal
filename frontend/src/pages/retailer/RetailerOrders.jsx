import React, { useState, useEffect } from 'react'
import { motion } from 'framer-motion'
import {
  ClipboardList,
  Search,
  Eye,
  Package,
  Truck,
  CheckCircle,
  Clock,
  XCircle
} from 'lucide-react'
import Sidebar from '../../components/common/Sidebar'
import { SkeletonTable } from '../../components/common/LoadingSkeleton'

const RetailerOrders = () => {
  const [loading, setLoading] = useState(true)
  const [orders, setOrders] = useState([])
  const [searchQuery, setSearchQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [selectedOrder, setSelectedOrder] = useState(null)

  useEffect(() => {
    setTimeout(() => {
      setOrders([
        { id: 'ORD-4521', date: '2024-01-15', items: 12, total: 45000, status: 'delivered', products: [
          { name: 'V-Guard Inverter Battery 150Ah', qty: 2, price: 18500 },
          { name: 'V-Guard Ceiling Fan 1200mm', qty: 5, price: 3200 },
          { name: 'V-Guard Stabilizer 4KVA', qty: 1, price: 8500 },
          { name: 'V-Guard FR Wire 2.5mm', qty: 4, price: 4200 },
        ]},
        { id: 'ORD-4520', date: '2024-01-12', items: 8, total: 32500, status: 'dispatched', products: [
          { name: 'V-Guard Inverter Battery 100Ah', qty: 1, price: 12800 },
          { name: 'V-Guard Ceiling Fan 1400mm', qty: 3, price: 3800 },
          { name: 'V-Guard Water Heater 15L', qty: 2, price: 7200 },
          { name: 'V-Guard Stabilizer 2KVA', qty: 2, price: 5200 },
        ]},
        { id: 'ORD-4519', date: '2024-01-10', items: 15, total: 67200, status: 'pending', products: [
          { name: 'V-Guard Inverter Battery 200Ah', qty: 2, price: 24500 },
          { name: 'V-Guard Cooler 70L', qty: 1, price: 12500 },
          { name: 'V-Guard UPS 1KVA', qty: 1, price: 14500 },
          { name: 'V-Guard FR Wire 4mm', qty: 5, price: 5800 },
          { name: 'V-Guard Ceiling Fan 1200mm', qty: 6, price: 3200 },
        ]},
        { id: 'ORD-4518', date: '2024-01-08', items: 6, total: 23400, status: 'confirmed', products: [
          { name: 'V-Guard Water Heater 25L', qty: 2, price: 9500 },
          { name: 'V-Guard Stabilizer 4KVA', qty: 1, price: 8500 },
          { name: 'V-Guard FR Wire 2.5mm', qty: 1, price: 4200 },
        ]},
        { id: 'ORD-4517', date: '2024-01-05', items: 20, total: 89000, status: 'delivered', products: [
          { name: 'V-Guard Inverter Battery 150Ah', qty: 3, price: 18500 },
          { name: 'V-Guard Ceiling Fan 1200mm', qty: 8, price: 3200 },
          { name: 'V-Guard Stabilizer 2KVA', qty: 4, price: 5200 },
          { name: 'V-Guard Cooler 90L', qty: 2, price: 15800 },
          { name: 'V-Guard UPS 2KVA', qty: 1, price: 22500 },
          { name: 'V-Guard Water Heater 15L', qty: 2, price: 7200 },
        ]},
        { id: 'ORD-4516', date: '2024-01-03', items: 4, total: 18500, status: 'rejected', products: [
          { name: 'V-Guard Inverter Battery 100Ah', qty: 1, price: 12800 },
          { name: 'V-Guard Stabilizer 2KVA', qty: 1, price: 5200 },
        ]},
        { id: 'ORD-4515', date: '2024-01-01', items: 10, total: 45600, status: 'delivered', products: [
          { name: 'V-Guard Inverter Battery 150Ah', qty: 2, price: 18500 },
          { name: 'V-Guard Ceiling Fan 1400mm', qty: 2, price: 3800 },
          { name: 'V-Guard Water Heater 15L', qty: 2, price: 7200 },
        ]},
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

  const filteredOrders = orders.filter(order => {
    const matchesSearch = order.id.toLowerCase().includes(searchQuery.toLowerCase())
    const matchesStatus = statusFilter === 'all' || order.status === statusFilter
    return matchesSearch && matchesStatus
  })

  return (
    <div className="min-h-screen bg-primary-black">
      <Sidebar role="retailer" />
      <div className="ml-64 pt-16">
        <div className="p-6 max-w-7xl mx-auto">
          <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }} className="mb-8">
            <h1 className="text-2xl font-bold text-white">My Orders</h1>
            <p className="text-text-secondary mt-1">Track and manage your order history</p>
          </motion.div>

          <div className="flex flex-wrap gap-4 mb-6">
            <div className="flex-1 min-w-[300px] relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-text-muted" />
              <input
                type="text"
                placeholder="Search orders..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="input-field pl-10"
              />
            </div>
            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="input-field w-48">
              <option value="all">All Status</option>
              <option value="pending">Pending</option>
              <option value="confirmed">Confirmed</option>
              <option value="dispatched">Dispatched</option>
              <option value="delivered">Delivered</option>
              <option value="rejected">Rejected</option>
            </select>
          </div>

          {loading ? (
            <SkeletonTable rows={5} />
          ) : (
            <div className="card overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead>
                    <tr>
                      <th className="table-header">Order ID</th>
                      <th className="table-header">Date</th>
                      <th className="table-header">Items</th>
                      <th className="table-header">Total</th>
                      <th className="table-header">Status</th>
                      <th className="table-header">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredOrders.map((order) => (
                      <tr key={order.id} className="table-row">
                        <td className="table-cell text-sm font-medium">{order.id}</td>
                        <td className="table-cell text-sm text-text-secondary">{order.date}</td>
                        <td className="table-cell text-sm">{order.items}</td>
                        <td className="table-cell text-sm font-medium">₹{order.total.toLocaleString()}</td>
                        <td className="table-cell">{getStatusBadge(order.status)}</td>
                        <td className="table-cell">
                          <button onClick={() => setSelectedOrder(order)} className="p-2 text-text-muted hover:text-accent-gold transition-colors">
                            <Eye className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {filteredOrders.length === 0 && (
                <div className="text-center py-12">
                  <ClipboardList className="w-12 h-12 text-text-muted mx-auto mb-3" />
                  <p className="text-text-secondary">No orders found</p>
                </div>
              )}
            </div>
          )}

          {/* Order Detail Modal */}
          {selectedOrder && (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-center justify-center p-4" onClick={() => setSelectedOrder(null)}>
              <motion.div initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="bg-primary-dark border border-primary-gray rounded-xl max-w-2xl w-full max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
                <div className="p-6 border-b border-primary-gray/30">
                  <div className="flex items-center justify-between">
                    <div>
                      <h2 className="text-xl font-bold text-white">{selectedOrder.id}</h2>
                      <p className="text-text-muted text-sm">Placed on {selectedOrder.date}</p>
                    </div>
                    {getStatusBadge(selectedOrder.status)}
                  </div>
                </div>

                <div className="p-6">
                  <div className="flex items-center justify-between mb-8 relative">
                    {['pending', 'confirmed', 'dispatched', 'delivered'].map((step, i) => {
                      const StatusIcon = getStatusIcon(step)
                      const isActive = ['pending', 'confirmed', 'dispatched', 'delivered'].indexOf(selectedOrder.status) >= i
                      const isCurrent = selectedOrder.status === step
                      return (
                        <div key={step} className="flex flex-col items-center relative z-10">
                          <div className={`w-10 h-10 rounded-full flex items-center justify-center ${isActive ? 'bg-accent-gold text-primary-black' : 'bg-primary-gray text-text-muted'} ${isCurrent ? 'ring-4 ring-accent-gold/20' : ''}`}>
                            <StatusIcon className="w-5 h-5" />
                          </div>
                          <span className={`text-xs mt-2 capitalize ${isActive ? 'text-white' : 'text-text-muted'}`}>{step}</span>
                        </div>
                      )
                    })}
                    <div className="absolute top-5 left-0 right-0 h-0.5 bg-primary-gray -z-0">
                      <div className="h-full bg-accent-gold transition-all" style={{ width: `${(['pending', 'confirmed', 'dispatched', 'delivered'].indexOf(selectedOrder.status) / 3) * 100}%` }} />
                    </div>
                  </div>

                  <h3 className="text-white font-semibold mb-4">Order Items</h3>
                  <div className="space-y-3">
                    {selectedOrder.products.map((product, i) => (
                      <div key={i} className="flex items-center justify-between p-3 bg-primary-black rounded-lg">
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-10 bg-primary-gray rounded-lg flex items-center justify-center">
                            <Package className="w-5 h-5 text-accent-gold" />
                          </div>
                          <div>
                            <p className="text-white text-sm font-medium">{product.name}</p>
                            <p className="text-text-muted text-xs">Qty: {product.qty}</p>
                          </div>
                        </div>
                        <p className="text-white font-medium">₹{(product.price * product.qty).toLocaleString()}</p>
                      </div>
                    ))}
                  </div>

                  <div className="border-t border-primary-gray/30 mt-6 pt-4">
                    <div className="flex justify-between text-white font-bold text-lg">
                      <span>Total Amount</span>
                      <span>₹{selectedOrder.total.toLocaleString()}</span>
                    </div>
                  </div>
                </div>

                <div className="p-6 border-t border-primary-gray/30 flex justify-end">
                  <button onClick={() => setSelectedOrder(null)} className="btn-secondary py-2 px-6">Close</button>
                </div>
              </motion.div>
            </motion.div>
          )}
        </div>
      </div>
    </div>
  )
}

export default RetailerOrders
