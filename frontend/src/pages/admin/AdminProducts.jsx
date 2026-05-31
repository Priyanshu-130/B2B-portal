import React, { useState, useEffect } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import {
  Search,
  Plus,
  Edit2,
  Trash2,
  X,
  Zap,
  ChevronLeft,
  ChevronRight,
  Package
} from 'lucide-react'
import Sidebar from '../../components/common/Sidebar'
import { SkeletonTable } from '../../components/common/LoadingSkeleton'
import toast from 'react-hot-toast'

const AdminProducts = () => {
  const [loading, setLoading] = useState(true)
  const [products, setProducts] = useState([])
  const [filteredProducts, setFilteredProducts] = useState([])
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedCategory, setSelectedCategory] = useState('All')
  const [showModal, setShowModal] = useState(false)
  const [editingProduct, setEditingProduct] = useState(null)
  const [currentPage, setCurrentPage] = useState(1)
  const itemsPerPage = 10

  const categories = ['All', 'Inverter Batteries', 'Ceiling Fans', 'Stabilizers', 'Wires & Cables', 'Coolers', 'Water Heaters', 'UPS']

  const [formData, setFormData] = useState({
    name: '',
    category: 'Inverter Batteries',
    price: '',
    stock: '',
    threshold: '',
    specs: '',
    description: ''
  })

  useEffect(() => {
    setTimeout(() => {
      const demoProducts = [
        { id: 1, name: 'V-Guard Inverter Battery 150Ah', category: 'Inverter Batteries', price: 18500, stock: 45, threshold: 20, specs: '150Ah | 12V | 3 Year Warranty', description: 'High capacity inverter battery' },
        { id: 2, name: 'V-Guard Inverter Battery 200Ah', category: 'Inverter Batteries', price: 24500, stock: 32, threshold: 15, specs: '200Ah | 12V | 3 Year Warranty', description: 'Premium inverter battery' },
        { id: 3, name: 'V-Guard Ceiling Fan 1200mm', category: 'Ceiling Fans', price: 3200, stock: 120, threshold: 30, specs: '1200mm | 75W | 5 Star', description: 'Energy efficient ceiling fan' },
        { id: 4, name: 'V-Guard Ceiling Fan 1400mm', category: 'Ceiling Fans', price: 3800, stock: 85, threshold: 25, specs: '1400mm | 80W | 5 Star', description: 'Large ceiling fan' },
        { id: 5, name: 'V-Guard Stabilizer 4KVA', category: 'Stabilizers', price: 8500, stock: 28, threshold: 10, specs: '4KVA | 90-300V | Digital', description: 'High capacity stabilizer' },
        { id: 6, name: 'V-Guard Stabilizer 2KVA', category: 'Stabilizers', price: 5200, stock: 45, threshold: 15, specs: '2KVA | 90-300V | Wall Mount', description: 'Compact stabilizer' },
        { id: 7, name: 'V-Guard FR Wire 2.5mm (90m)', category: 'Wires & Cables', price: 4200, stock: 67, threshold: 20, specs: '2.5mm | 90m | FR Grade', description: 'Fire retardant wire' },
        { id: 8, name: 'V-Guard FR Wire 4mm (90m)', category: 'Wires & Cables', price: 5800, stock: 45, threshold: 15, specs: '4mm | 90m | FR Grade', description: 'Heavy duty wire' },
        { id: 9, name: 'V-Guard Cooler 70L', category: 'Coolers', price: 12500, stock: 18, threshold: 10, specs: '70L | Honeycomb | Remote', description: 'Efficient air cooler' },
        { id: 10, name: 'V-Guard Cooler 90L', category: 'Coolers', price: 15800, stock: 12, threshold: 8, specs: '90L | Honeycomb | Inverter', description: 'Large capacity cooler' },
        { id: 11, name: 'V-Guard Water Heater 15L', category: 'Water Heaters', price: 7200, stock: 35, threshold: 12, specs: '15L | 5 Star | Glass', description: 'Instant water heater' },
        { id: 12, name: 'V-Guard Water Heater 25L', category: 'Water Heaters', price: 9500, stock: 22, threshold: 10, specs: '25L | 5 Star | Glass', description: 'Storage water heater' },
        { id: 13, name: 'V-Guard UPS 1KVA', category: 'UPS', price: 14500, stock: 15, threshold: 8, specs: '1KVA | Pure Sine | LCD', description: 'Reliable UPS' },
        { id: 14, name: 'V-Guard UPS 2KVA', category: 'UPS', price: 22500, stock: 8, threshold: 5, specs: '2KVA | Pure Sine | LCD', description: 'High capacity UPS' },
        { id: 15, name: 'V-Guard Inverter Battery 100Ah', category: 'Inverter Batteries', price: 12800, stock: 55, threshold: 20, specs: '100Ah | 12V | 2 Year', description: 'Standard battery' },
      ]
      setProducts(demoProducts)
      setFilteredProducts(demoProducts)
      setLoading(false)
    }, 1200)
  }, [])

  useEffect(() => {
    let filtered = products
    if (searchQuery) {
      filtered = filtered.filter(p =>
        p.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        p.category.toLowerCase().includes(searchQuery.toLowerCase())
      )
    }
    if (selectedCategory !== 'All') {
      filtered = filtered.filter(p => p.category === selectedCategory)
    }
    setFilteredProducts(filtered)
    setCurrentPage(1)
  }, [searchQuery, selectedCategory, products])

  const totalPages = Math.ceil(filteredProducts.length / itemsPerPage)
  const paginatedProducts = filteredProducts.slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage)

  const handleSubmit = (e) => {
    e.preventDefault()
    if (editingProduct) {
      setProducts(prev => prev.map(p => p.id === editingProduct.id ? { ...p, ...formData, price: parseInt(formData.price), stock: parseInt(formData.stock), threshold: parseInt(formData.threshold) } : p))
      toast.success('Product updated successfully')
    } else {
      const newProduct = {
        id: Math.max(...products.map(p => p.id)) + 1,
        ...formData,
        price: parseInt(formData.price),
        stock: parseInt(formData.stock),
        threshold: parseInt(formData.threshold)
      }
      setProducts(prev => [...prev, newProduct])
      toast.success('Product added successfully')
    }
    closeModal()
  }

  const handleDelete = (id) => {
    if (window.confirm('Are you sure you want to delete this product?')) {
      setProducts(prev => prev.filter(p => p.id !== id))
      toast.success('Product deleted successfully')
    }
  }

  const openModal = (product = null) => {
    if (product) {
      setEditingProduct(product)
      setFormData({
        name: product.name,
        category: product.category,
        price: product.price.toString(),
        stock: product.stock.toString(),
        threshold: product.threshold.toString(),
        specs: product.specs,
        description: product.description
      })
    } else {
      setEditingProduct(null)
      setFormData({ name: '', category: 'Inverter Batteries', price: '', stock: '', threshold: '', specs: '', description: '' })
    }
    setShowModal(true)
  }

  const closeModal = () => {
    setShowModal(false)
    setEditingProduct(null)
  }

  const getStockStatus = (stock, threshold) => {
    if (stock <= threshold * 0.5) return { label: 'Critical', class: 'badge-lowstock' }
    if (stock <= threshold) return { label: 'Low', class: 'badge-pending' }
    return { label: 'Good', class: 'badge-instock' }
  }

  return (
    <div className="min-h-screen bg-primary-black">
      <Sidebar role="admin" />
      <div className="ml-64 pt-16">
        <div className="p-6 max-w-7xl mx-auto">
          <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }} className="mb-8">
            <div className="flex items-center justify-between">
              <div>
                <h1 className="text-2xl font-bold text-white">Product Management</h1>
                <p className="text-text-secondary mt-1">Manage your product catalog</p>
              </div>
              <button onClick={() => openModal()} className="btn-primary flex items-center gap-2">
                <Plus className="w-5 h-5" /> Add Product
              </button>
            </div>
          </motion.div>

          <div className="flex flex-wrap gap-4 mb-6">
            <div className="flex-1 min-w-[300px] relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-text-muted" />
              <input type="text" placeholder="Search products..." value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} className="input-field pl-10" />
            </div>
            <select value={selectedCategory} onChange={(e) => setSelectedCategory(e.target.value)} className="input-field w-48">
              {categories.map(cat => <option key={cat} value={cat}>{cat}</option>)}
            </select>
          </div>

          {loading ? (
            <SkeletonTable rows={10} />
          ) : (
            <div className="card overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead>
                    <tr>
                      <th className="table-header">Product</th>
                      <th className="table-header">Category</th>
                      <th className="table-header">Price</th>
                      <th className="table-header">Stock</th>
                      <th className="table-header">Status</th>
                      <th className="table-header">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {paginatedProducts.map((product) => (
                      <tr key={product.id} className="table-row">
                        <td className="table-cell">
                          <div className="flex items-center gap-3">
                            <div className="w-10 h-10 bg-primary-black rounded-lg flex items-center justify-center flex-shrink-0">
                              <Zap className="w-5 h-5 text-accent-gold/50" />
                            </div>
                            <div>
                              <p className="text-white text-sm font-medium">{product.name}</p>
                              <p className="text-text-muted text-xs">{product.specs}</p>
                            </div>
                          </div>
                        </td>
                        <td className="table-cell text-sm text-text-secondary">{product.category}</td>
                        <td className="table-cell text-sm font-medium">₹{product.price.toLocaleString()}</td>
                        <td className="table-cell text-sm">
                          <div className="flex items-center gap-2">
                            <span className={product.stock <= product.threshold ? 'text-status-error' : 'text-white'}>{product.stock}</span>
                            <span className="text-text-muted text-xs">/ {product.threshold} threshold</span>
                          </div>
                        </td>
                        <td className="table-cell">
                          {(() => {
                            const status = getStockStatus(product.stock, product.threshold)
                            return <span className={`badge ${status.class}`}>{status.label}</span>
                          })()}
                        </td>
                        <td className="table-cell">
                          <div className="flex items-center gap-2">
                            <button onClick={() => openModal(product)} className="p-2 text-text-muted hover:text-accent-gold transition-colors">
                              <Edit2 className="w-4 h-4" />
                            </button>
                            <button onClick={() => handleDelete(product.id)} className="p-2 text-text-muted hover:text-status-error transition-colors">
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {filteredProducts.length === 0 && (
                <div className="text-center py-12">
                  <Package className="w-12 h-12 text-text-muted mx-auto mb-3" />
                  <p className="text-text-secondary">No products found</p>
                </div>
              )}

              {totalPages > 1 && (
                <div className="flex items-center justify-between p-4 border-t border-primary-gray/20">
                  <p className="text-text-muted text-sm">
                    Showing {(currentPage - 1) * itemsPerPage + 1} to {Math.min(currentPage * itemsPerPage, filteredProducts.length)} of {filteredProducts.length} products
                  </p>
                  <div className="flex items-center gap-2">
                    <button onClick={() => setCurrentPage(p => Math.max(1, p - 1))} disabled={currentPage === 1} className="p-2 rounded-lg bg-primary-gray text-text-secondary hover:text-white disabled:opacity-50">
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <span className="text-white text-sm">{currentPage} / {totalPages}</span>
                    <button onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))} disabled={currentPage === totalPages} className="p-2 rounded-lg bg-primary-gray text-text-secondary hover:text-white disabled:opacity-50">
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          <AnimatePresence>
            {showModal && (
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-center justify-center p-4" onClick={closeModal}>
                <motion.div initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.9, opacity: 0 }} className="bg-primary-dark border border-primary-gray rounded-xl max-w-lg w-full max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
                  <div className="p-6 border-b border-primary-gray/30 flex items-center justify-between">
                    <h2 className="text-xl font-bold text-white">{editingProduct ? 'Edit Product' : 'Add New Product'}</h2>
                    <button onClick={closeModal} className="text-text-muted hover:text-white"><X className="w-5 h-5" /></button>
                  </div>
                  <form onSubmit={handleSubmit} className="p-6 space-y-5">
                    <div>
                      <label className="block text-sm font-medium text-text-secondary mb-2">Product Name</label>
                      <input type="text" required value={formData.name} onChange={(e) => setFormData({ ...formData, name: e.target.value })} className="input-field" placeholder="Enter product name" />
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-text-secondary mb-2">Category</label>
                      <select value={formData.category} onChange={(e) => setFormData({ ...formData, category: e.target.value })} className="input-field">
                        {categories.filter(c => c !== 'All').map(cat => <option key={cat} value={cat}>{cat}</option>)}
                      </select>
                    </div>
                    <div className="grid grid-cols-3 gap-4">
                      <div>
                        <label className="block text-sm font-medium text-text-secondary mb-2">Price</label>
                        <input type="number" required value={formData.price} onChange={(e) => setFormData({ ...formData, price: e.target.value })} className="input-field" placeholder="0" />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-text-secondary mb-2">Stock</label>
                        <input type="number" required value={formData.stock} onChange={(e) => setFormData({ ...formData, stock: e.target.value })} className="input-field" placeholder="0" />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-text-secondary mb-2">Threshold</label>
                        <input type="number" required value={formData.threshold} onChange={(e) => setFormData({ ...formData, threshold: e.target.value })} className="input-field" placeholder="0" />
                      </div>
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-text-secondary mb-2">Specifications</label>
                      <input type="text" value={formData.specs} onChange={(e) => setFormData({ ...formData, specs: e.target.value })} className="input-field" placeholder="e.g., 150Ah | 12V | 3 Year Warranty" />
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-text-secondary mb-2">Description</label>
                      <textarea value={formData.description} onChange={(e) => setFormData({ ...formData, description: e.target.value })} className="input-field min-h-[80px] resize-none" placeholder="Enter product description" />
                    </div>
                    <div className="flex gap-3 pt-4">
                      <button type="button" onClick={closeModal} className="flex-1 btn-secondary py-2">Cancel</button>
                      <button type="submit" className="flex-1 btn-primary py-2">{editingProduct ? 'Update Product' : 'Add Product'}</button>
                    </div>
                  </form>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </div>
  )
}

export default AdminProducts
