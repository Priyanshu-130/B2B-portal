import React, { useState, useEffect } from 'react'
import { motion } from 'framer-motion'
import {
  Warehouse,
  AlertTriangle,
  Search,
  TrendingUp,
  TrendingDown,
  Package,
  Zap
} from 'lucide-react'
import Sidebar from '../../components/common/Sidebar'
import { SkeletonTable } from '../../components/common/LoadingSkeleton'
import toast from 'react-hot-toast'

const AdminInventory = () => {
  const [loading, setLoading] = useState(true)
  const [inventory, setInventory] = useState([])
  const [searchQuery, setSearchQuery] = useState('')
  const [filterStatus, setFilterStatus] = useState('all')

  useEffect(() => {
    setTimeout(() => {
      setInventory([
        { id: 1, name: 'V-Guard Inverter Battery 150Ah', category: 'Inverter Batteries', stock: 45, threshold: 20, incoming: 30, outgoing: 12 },
        { id: 2, name: 'V-Guard Inverter Battery 200Ah', category: 'Inverter Batteries', stock: 32, threshold: 15, incoming: 20, outgoing: 8 },
        { id: 3, name: 'V-Guard Ceiling Fan 1200mm', category: 'Ceiling Fans', stock: 120, threshold: 30, incoming: 50, outgoing: 45 },
        { id: 4, name: 'V-Guard Ceiling Fan 1400mm', category: 'Ceiling Fans', stock: 85, threshold: 25, incoming: 40, outgoing: 30 },
        { id: 5, name: 'V-Guard Stabilizer 4KVA', category: 'Stabilizers', stock: 28, threshold: 10, incoming: 15, outgoing: 5 },
        { id: 6, name: 'V-Guard Stabilizer 2KVA', category: 'Stabilizers', stock: 45, threshold: 15, incoming: 20, outgoing: 10 },
        { id: 7, name: 'V-Guard FR Wire 2.5mm (90m)', category: 'Wires & Cables', stock: 67, threshold: 20, incoming: 40, outgoing: 25 },
        { id: 8, name: 'V-Guard FR Wire 4mm (90m)', category: 'Wires & Cables', stock: 45, threshold: 15, incoming: 25, outgoing: 15 },
        { id: 9, name: 'V-Guard Cooler 70L', category: 'Coolers', stock: 18, threshold: 10, incoming: 10, outgoing: 3 },
        { id: 10, name: 'V-Guard Cooler 90L', category: 'Coolers', stock: 12, threshold: 8, incoming: 8, outgoing: 2 },
        { id: 11, name: 'V-Guard Water Heater 15L', category: 'Water Heaters', stock: 35, threshold: 12, incoming: 20, outgoing: 10 },
        { id: 12, name: 'V-Guard Water Heater 25L', category: 'Water Heaters', stock: 22, threshold: 10, incoming: 15, outgoing: 8 },
        { id: 13, name: 'V-Guard UPS 1KVA', category: 'UPS', stock: 15, threshold: 8, incoming: 10, outgoing: 5 },
        { id: 14, name: 'V-Guard UPS 2KVA', category: 'UPS', stock: 8, threshold: 5, incoming: 5, outgoing: 2 },
        { id: 15, name: 'V-Guard Inverter Battery 100Ah', category: 'Inverter Batteries', stock: 55, threshold: 20, incoming: 30, outgoing: 15 },
      ])
      setLoading(false)
    }, 1000)
  }, [])

  const getStockStatus = (stock, threshold) => {
    if (stock <= threshold * 0.5) return { label: 'Critical', class: 'badge-lowstock', alert: true }
    if (stock <= threshold) return { label: 'Low', class: 'badge-pending', alert: true }
    return { label: 'Good', class: 'badge-instock', alert: false }
  }

  const filteredInventory = inventory.filter(item => {
    const matchesSearch = item.name.toLowerCase().includes(searchQuery.toLowerCase())
    const status = getStockStatus(item.stock, item.threshold)
    const matchesStatus = filterStatus === 'all' || 
      (filterStatus === 'low' && status.alert) || 
      (filterStatus === 'good' && !status.alert)
    return matchesSearch && matchesStatus
  })

  const lowStockCount = inventory.filter(item => getStockStatus(item.stock, item.threshold).alert).length
  const totalStock = inventory.reduce((sum, item) => sum + item.stock, 0)
  const totalValue = inventory.reduce((sum, item) => sum + (item.stock * item.price || 0), 0)

  const restockItem = (id) => {
    setInventory(prev => prev.map(item => 
      item.id === id ? { ...item, stock: item.stock + 20, incoming: item.incoming + 20 } : item
    ))
    toast.success('Stock restocked successfully')
  }

  return (
    <div className="min-h-screen bg-primary-black">
      <Sidebar role="admin" />
      <div className="ml-64 pt-16">
        <div className="p-6 max-w-7xl mx-auto">
          <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }} className="mb-8">
            <h1 className="text-2xl font-bold text-white">Inventory Management</h1>
            <p className="text-text-secondary mt-1">Track and manage your stock levels</p>
          </motion.div>

          {/* Stats */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-8">
            <div className="card">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-text-muted text-sm">Total Stock Units</p>
                  <p className="text-2xl font-bold text-white">{totalStock.toLocaleString()}</p>
                </div>
                <div className="w-12 h-12 bg-accent-gold/10 rounded-lg flex items-center justify-center">
                  <Warehouse className="w-6 h-6 text-accent-gold" />
                </div>
              </div>
            </div>
            <div className="card">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-text-muted text-sm">Low Stock Items</p>
                  <p className="text-2xl font-bold text-status-error">{lowStockCount}</p>
                </div>
                <div className="w-12 h-12 bg-status-error/10 rounded-lg flex items-center justify-center">
                  <AlertTriangle className="w-6 h-6 text-status-error" />
                </div>
              </div>
            </div>
            <div className="card">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-text-muted text-sm">Inventory Value</p>
                  <p className="text-2xl font-bold text-white">₹{(totalValue / 100000).toFixed(1)}L</p>
                </div>
                <div className="w-12 h-12 bg-status-success/10 rounded-lg flex items-center justify-center">
                  <TrendingUp className="w-6 h-6 text-status-success" />
                </div>
              </div>
            </div>
          </div>

          {/* Filters */}
          <div className="flex flex-wrap gap-4 mb-6">
            <div className="flex-1 min-w-[300px] relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-text-muted" />
              <input type="text" placeholder="Search inventory..." value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} className="input-field pl-10" />
            </div>
            <select value={filterStatus} onChange={(e) => setFilterStatus(e.target.value)} className="input-field w-48">
              <option value="all">All Items</option>
              <option value="low">Low Stock</option>
              <option value="good">Good Stock</option>
            </select>
          </div>

          {/* Inventory Table */}
          {loading ? (
            <SkeletonTable rows={10} />
          ) : (
            <div className="card overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead>
                    <tr>
                      <th className="table-header">Product</th>
                      <th className="table-header">Current Stock</th>
                      <th className="table-header">Threshold</th>
                      <th className="table-header">Incoming</th>
                      <th className="table-header">Outgoing</th>
                      <th className="table-header">Status</th>
                      <th className="table-header">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredInventory.map((item) => {
                      const status = getStockStatus(item.stock, item.threshold)
                      return (
                        <tr key={item.id} className="table-row">
                          <td className="table-cell">
                            <div className="flex items-center gap-3">
                              <div className="w-10 h-10 bg-primary-black rounded-lg flex items-center justify-center flex-shrink-0">
                                <Zap className="w-5 h-5 text-accent-gold/50" />
                              </div>
                              <div>
                                <p className="text-white text-sm font-medium">{item.name}</p>
                                <p className="text-text-muted text-xs">{item.category}</p>
                              </div>
                            </div>
                          </td>
                          <td className="table-cell">
                            <span className={`text-sm font-medium ${status.alert ? 'text-status-error' : 'text-white'}`}>
                              {item.stock}
                            </span>
                          </td>
                          <td className="table-cell text-sm text-text-secondary">{item.threshold}</td>
                          <td className="table-cell">
                            <div className="flex items-center gap-1 text-status-success">
                              <TrendingUp className="w-3 h-3" />
                              <span className="text-sm">+{item.incoming}</span>
                            </div>
                          </td>
                          <td className="table-cell">
                            <div className="flex items-center gap-1 text-status-error">
                              <TrendingDown className="w-3 h-3" />
                              <span className="text-sm">-{item.outgoing}</span>
                            </div>
                          </td>
                          <td className="table-cell">
                            <span className={`badge ${status.class}`}>{status.label}</span>
                          </td>
                          <td className="table-cell">
                            <button onClick={() => restockItem(item.id)} className="text-accent-gold text-sm hover:text-accent-deepgold font-medium">
                              Restock
                            </button>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>

              {filteredInventory.length === 0 && (
                <div className="text-center py-12">
                  <Package className="w-12 h-12 text-text-muted mx-auto mb-3" />
                  <p className="text-text-secondary">No inventory items found</p>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

export default AdminInventory
