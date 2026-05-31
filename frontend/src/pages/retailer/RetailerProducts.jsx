import React, { useState, useEffect } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import {
  Search,
  ShoppingCart,
  Plus,
  Minus,
  Zap,
  Grid3X3,
  List,
  SlidersHorizontal
} from 'lucide-react'
import Sidebar from '../../components/common/Sidebar'
import { SkeletonProduct } from '../../components/common/LoadingSkeleton'
import toast from 'react-hot-toast'

const RetailerProducts = () => {
  const [loading, setLoading] = useState(true)
  const [products, setProducts] = useState([])
  const [filteredProducts, setFilteredProducts] = useState([])
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedCategory, setSelectedCategory] = useState('All')
  const [viewMode, setViewMode] = useState('grid')
  const [cart, setCart] = useState({})
  const [showFilters, setShowFilters] = useState(false)

  const categories = ['All', 'Inverter Batteries', 'Ceiling Fans', 'Stabilizers', 'Wires & Cables', 'Coolers', 'Water Heaters', 'UPS']

  useEffect(() => {
    setTimeout(() => {
      const demoProducts = [
        { id: 1, name: 'V-Guard Inverter Battery 150Ah', category: 'Inverter Batteries', price: 18500, stock: 45, specs: '150Ah | 12V | 3 Year Warranty' },
        { id: 2, name: 'V-Guard Inverter Battery 200Ah', category: 'Inverter Batteries', price: 24500, stock: 32, specs: '200Ah | 12V | 3 Year Warranty' },
        { id: 3, name: 'V-Guard Ceiling Fan 1200mm', category: 'Ceiling Fans', price: 3200, stock: 120, specs: '1200mm | 75W | 5 Star Rated' },
        { id: 4, name: 'V-Guard Ceiling Fan 1400mm', category: 'Ceiling Fans', price: 3800, stock: 85, specs: '1400mm | 80W | 5 Star Rated' },
        { id: 5, name: 'V-Guard Stabilizer 4KVA', category: 'Stabilizers', price: 8500, stock: 28, specs: '4KVA | 90-300V | Digital Display' },
        { id: 6, name: 'V-Guard Stabilizer 2KVA', category: 'Stabilizers', price: 5200, stock: 45, specs: '2KVA | 90-300V | Wall Mount' },
        { id: 7, name: 'V-Guard FR Wire 2.5mm (90m)', category: 'Wires & Cables', price: 4200, stock: 67, specs: '2.5mm | 90m | FR Grade' },
        { id: 8, name: 'V-Guard FR Wire 4mm (90m)', category: 'Wires & Cables', price: 5800, stock: 45, specs: '4mm | 90m | FR Grade' },
        { id: 9, name: 'V-Guard Cooler 70L', category: 'Coolers', price: 12500, stock: 18, specs: '70L | Honeycomb | Remote Control' },
        { id: 10, name: 'V-Guard Cooler 90L', category: 'Coolers', price: 15800, stock: 12, specs: '90L | Honeycomb | Inverter Compatible' },
        { id: 11, name: 'V-Guard Water Heater 15L', category: 'Water Heaters', price: 7200, stock: 35, specs: '15L | 5 Star | Glass Lined Tank' },
        { id: 12, name: 'V-Guard Water Heater 25L', category: 'Water Heaters', price: 9500, stock: 22, specs: '25L | 5 Star | Glass Lined Tank' },
        { id: 13, name: 'V-Guard UPS 1KVA', category: 'UPS', price: 14500, stock: 15, specs: '1KVA | Pure Sine Wave | LCD Display' },
        { id: 14, name: 'V-Guard UPS 2KVA', category: 'UPS', price: 22500, stock: 8, specs: '2KVA | Pure Sine Wave | LCD Display' },
        { id: 15, name: 'V-Guard Inverter Battery 100Ah', category: 'Inverter Batteries', price: 12800, stock: 55, specs: '100Ah | 12V | 2 Year Warranty' },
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
  }, [searchQuery, selectedCategory, products])

  const addToCart = (productId) => {
    setCart(prev => ({ ...prev, [productId]: (prev[productId] || 0) + 1 }))
    toast.success('Added to cart')
  }

  const updateQuantity = (productId, delta) => {
    setCart(prev => {
      const current = prev[productId] || 0
      const newQty = Math.max(0, current + delta)
      if (newQty === 0) {
        const { [productId]: _, ...rest } = prev
        return rest
      }
      return { ...prev, [productId]: newQty }
    })
  }

  const getCartTotal = () => {
    return Object.entries(cart).reduce((total, [id, qty]) => {
      const product = products.find(p => p.id === parseInt(id))
      return total + (product ? product.price * qty : 0)
    }, 0)
  }

  const getCartCount = () => Object.values(cart).reduce((sum, qty) => sum + qty, 0)

  const getStockStatus = (stock) => {
    if (stock <= 10) return { label: 'Low Stock', class: 'badge-lowstock' }
    if (stock <= 25) return { label: 'Limited', class: 'badge-pending' }
    return { label: 'In Stock', class: 'badge-instock' }
  }

  return (
    <div className="min-h-screen bg-primary-black">
      <Sidebar role="retailer" />
      <div className="ml-64 pt-16">
        <div className="p-6 max-w-7xl mx-auto">
          <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }} className="mb-8">
            <div className="flex items-center justify-between">
              <div>
                <h1 className="text-2xl font-bold text-white">Products Catalog</h1>
                <p className="text-text-secondary mt-1">Browse and order electrical products</p>
              </div>
              <a href="/retailer/cart" className="btn-primary flex items-center gap-2 relative">
                <ShoppingCart className="w-5 h-5" />
                Cart
                {getCartCount() > 0 && (
                  <span className="absolute -top-2 -right-2 w-5 h-5 bg-status-error rounded-full text-xs flex items-center justify-center text-white font-medium">
                    {getCartCount()}
                  </span>
                )}
              </a>
            </div>
          </motion.div>

          {/* Search and Filters */}
          <div className="mb-6 space-y-4">
            <div className="flex flex-wrap gap-4 items-center">
              <div className="flex-1 min-w-[300px] relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-text-muted" />
                <input
                  type="text"
                  placeholder="Search products..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="input-field pl-10"
                />
              </div>
              <button
                onClick={() => setShowFilters(!showFilters)}
                className="flex items-center gap-2 px-4 py-3 bg-primary-dark border border-primary-gray rounded-lg text-text-secondary hover:border-accent-gold transition-colors"
              >
                <SlidersHorizontal className="w-4 h-4" />
                Filters
              </button>
              <div className="flex bg-primary-dark border border-primary-gray rounded-lg overflow-hidden">
                <button onClick={() => setViewMode('grid')} className={`p-3 ${viewMode === 'grid' ? 'bg-accent-gold text-primary-black' : 'text-text-secondary hover:text-white'}`}>
                  <Grid3X3 className="w-4 h-4" />
                </button>
                <button onClick={() => setViewMode('list')} className={`p-3 ${viewMode === 'list' ? 'bg-accent-gold text-primary-black' : 'text-text-secondary hover:text-white'}`}>
                  <List className="w-4 h-4" />
                </button>
              </div>
            </div>

            <AnimatePresence>
              {showFilters && (
                <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} className="bg-primary-dark border border-primary-gray rounded-lg p-4">
                  <div className="flex flex-wrap gap-2">
                    {categories.map(cat => (
                      <button
                        key={cat}
                        onClick={() => setSelectedCategory(cat)}
                        className={`px-4 py-2 rounded-lg text-sm font-medium transition-all ${
                          selectedCategory === cat
                            ? 'bg-accent-gold text-primary-black'
                            : 'bg-primary-black text-text-secondary hover:text-white border border-primary-gray'
                        }`}
                      >
                        {cat}
                      </button>
                    ))}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Products */}
          {loading ? (
            <div className={viewMode === 'grid' ? 'grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6' : 'space-y-4'}>
              {[1, 2, 3, 4, 5, 6].map((i) => <SkeletonProduct key={i} />)}
            </div>
          ) : filteredProducts.length === 0 ? (
            <div className="text-center py-20">
              <Zap className="w-16 h-16 text-text-muted mx-auto mb-4" />
              <h3 className="text-xl font-semibold text-white mb-2">No products found</h3>
              <p className="text-text-secondary">Try adjusting your search or filters</p>
            </div>
          ) : viewMode === 'grid' ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {filteredProducts.map((product, i) => (
                <motion.div key={product.id} initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.05 }} className="card card-hover group">
                  <div className="bg-primary-black rounded-lg p-6 mb-4 flex items-center justify-center h-48">
                    <Zap className="w-16 h-16 text-accent-gold/30 group-hover:text-accent-gold/60 transition-colors" />
                  </div>
                  <div className="flex items-start justify-between mb-2">
                    <div>
                      <span className="text-accent-gold text-xs font-medium">{product.category}</span>
                      <h3 className="text-white font-semibold mt-1">{product.name}</h3>
                    </div>
                    <span className={getStockStatus(product.stock).class}>{getStockStatus(product.stock).label}</span>
                  </div>
                  <p className="text-text-muted text-sm mb-4">{product.specs}</p>
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-2xl font-bold text-white">₹{product.price.toLocaleString()}</p>
                      <p className="text-text-muted text-xs">per unit</p>
                    </div>
                    {cart[product.id] ? (
                      <div className="flex items-center gap-3 bg-primary-black rounded-lg p-1">
                        <button onClick={() => updateQuantity(product.id, -1)} className="w-8 h-8 flex items-center justify-center bg-primary-gray rounded hover:bg-accent-gold hover:text-primary-black transition-colors">
                          <Minus className="w-4 h-4" />
                        </button>
                        <span className="text-white font-medium w-8 text-center">{cart[product.id]}</span>
                        <button onClick={() => updateQuantity(product.id, 1)} className="w-8 h-8 flex items-center justify-center bg-primary-gray rounded hover:bg-accent-gold hover:text-primary-black transition-colors">
                          <Plus className="w-4 h-4" />
                        </button>
                      </div>
                    ) : (
                      <button onClick={() => addToCart(product.id)} className="btn-primary py-2 px-4 text-sm flex items-center gap-2">
                        <Plus className="w-4 h-4" /> Add
                      </button>
                    )}
                  </div>
                </motion.div>
              ))}
            </div>
          ) : (
            <div className="space-y-4">
              {filteredProducts.map((product, i) => (
                <motion.div key={product.id} initial={{ opacity: 0, x: -20 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: i * 0.05 }} className="card flex items-center gap-6 group">
                  <div className="w-24 h-24 bg-primary-black rounded-lg flex items-center justify-center flex-shrink-0">
                    <Zap className="w-10 h-10 text-accent-gold/30 group-hover:text-accent-gold/60 transition-colors" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-3 mb-1">
                      <span className="text-accent-gold text-xs font-medium">{product.category}</span>
                      <span className={getStockStatus(product.stock).class}>{getStockStatus(product.stock).label}</span>
                    </div>
                    <h3 className="text-white font-semibold">{product.name}</h3>
                    <p className="text-text-muted text-sm">{product.specs}</p>
                  </div>
                  <div className="text-right flex-shrink-0">
                    <p className="text-xl font-bold text-white">₹{product.price.toLocaleString()}</p>
                    <p className="text-text-muted text-xs mb-3">per unit</p>
                    {cart[product.id] ? (
                      <div className="flex items-center gap-3 bg-primary-black rounded-lg p-1">
                        <button onClick={() => updateQuantity(product.id, -1)} className="w-8 h-8 flex items-center justify-center bg-primary-gray rounded hover:bg-accent-gold hover:text-primary-black transition-colors">
                          <Minus className="w-4 h-4" />
                        </button>
                        <span className="text-white font-medium w-8 text-center">{cart[product.id]}</span>
                        <button onClick={() => updateQuantity(product.id, 1)} className="w-8 h-8 flex items-center justify-center bg-primary-gray rounded hover:bg-accent-gold hover:text-primary-black transition-colors">
                          <Plus className="w-4 h-4" />
                        </button>
                      </div>
                    ) : (
                      <button onClick={() => addToCart(product.id)} className="btn-primary py-2 px-4 text-sm flex items-center gap-2">
                        <Plus className="w-4 h-4" /> Add to Cart
                      </button>
                    )}
                  </div>
                </motion.div>
              ))}
            </div>
          )}

          {/* Cart Summary */}
          {getCartCount() > 0 && (
            <motion.div initial={{ y: 100 }} animate={{ y: 0 }} className="fixed bottom-6 left-72 right-6 bg-primary-dark border border-accent-gold/30 rounded-xl p-4 shadow-glow-lg z-40">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-4">
                  <div className="w-10 h-10 bg-accent-gold/10 rounded-lg flex items-center justify-center">
                    <ShoppingCart className="w-5 h-5 text-accent-gold" />
                  </div>
                  <div>
                    <p className="text-white font-medium">{getCartCount()} items in cart</p>
                    <p className="text-text-muted text-sm">Total: ₹{getCartTotal().toLocaleString()}</p>
                  </div>
                </div>
                <a href="/retailer/cart" className="btn-primary">View Cart & Checkout</a>
              </div>
            </motion.div>
          )}
        </div>
      </div>
    </div>
  )
}

export default RetailerProducts
