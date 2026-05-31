import React, { useState, useEffect } from 'react'
import { motion } from 'framer-motion'
import {
  ShoppingCart,
  Trash2,
  Plus,
  Minus,
  ArrowLeft,
  CreditCard,
  Truck,
  Shield,
  Zap
} from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import Sidebar from '../../components/common/Sidebar'
import toast from 'react-hot-toast'

const CartPage = () => {
  const [cartItems, setCartItems] = useState([])
  const [loading, setLoading] = useState(true)
  const [placingOrder, setPlacingOrder] = useState(false)
  const navigate = useNavigate()

  const products = [
    { id: 1, name: 'V-Guard Inverter Battery 150Ah', category: 'Inverter Batteries', price: 18500, stock: 45 },
    { id: 2, name: 'V-Guard Inverter Battery 200Ah', category: 'Inverter Batteries', price: 24500, stock: 32 },
    { id: 3, name: 'V-Guard Ceiling Fan 1200mm', category: 'Ceiling Fans', price: 3200, stock: 120 },
    { id: 4, name: 'V-Guard Ceiling Fan 1400mm', category: 'Ceiling Fans', price: 3800, stock: 85 },
    { id: 5, name: 'V-Guard Stabilizer 4KVA', category: 'Stabilizers', price: 8500, stock: 28 },
    { id: 6, name: 'V-Guard Stabilizer 2KVA', category: 'Stabilizers', price: 5200, stock: 45 },
    { id: 7, name: 'V-Guard FR Wire 2.5mm (90m)', category: 'Wires & Cables', price: 4200, stock: 67 },
    { id: 8, name: 'V-Guard FR Wire 4mm (90m)', category: 'Wires & Cables', price: 5800, stock: 45 },
    { id: 9, name: 'V-Guard Cooler 70L', category: 'Coolers', price: 12500, stock: 18 },
    { id: 10, name: 'V-Guard Cooler 90L', category: 'Coolers', price: 15800, stock: 12 },
    { id: 11, name: 'V-Guard Water Heater 15L', category: 'Water Heaters', price: 7200, stock: 35 },
    { id: 12, name: 'V-Guard Water Heater 25L', category: 'Water Heaters', price: 9500, stock: 22 },
    { id: 13, name: 'V-Guard UPS 1KVA', category: 'UPS', price: 14500, stock: 15 },
    { id: 14, name: 'V-Guard UPS 2KVA', category: 'UPS', price: 22500, stock: 8 },
    { id: 15, name: 'V-Guard Inverter Battery 100Ah', category: 'Inverter Batteries', price: 12800, stock: 55 },
  ]

  useEffect(() => {
    setTimeout(() => {
      const savedCart = { 1: 2, 3: 5, 5: 1, 7: 3 }
      const items = Object.entries(savedCart).map(([id, qty]) => {
        const product = products.find(p => p.id === parseInt(id))
        return { ...product, quantity: qty }
      }).filter(Boolean)
      setCartItems(items)
      setLoading(false)
    }, 800)
  }, [])

  const updateQuantity = (id, delta) => {
    setCartItems(prev => prev.map(item => {
      if (item.id === id) {
        const newQty = Math.max(1, Math.min(item.quantity + delta, item.stock))
        return { ...item, quantity: newQty }
      }
      return item
    }))
  }

  const removeItem = (id) => {
    setCartItems(prev => prev.filter(item => item.id !== id))
    toast.success('Item removed from cart')
  }

  const subtotal = cartItems.reduce((sum, item) => sum + item.price * item.quantity, 0)
  const tax = subtotal * 0.18
  const shipping = subtotal > 50000 ? 0 : 1500
  const total = subtotal + tax + shipping

  const placeOrder = async () => {
    setPlacingOrder(true)
    setTimeout(() => {
      toast.success('Order placed successfully!')
      setPlacingOrder(false)
      navigate('/retailer/orders')
    }, 2000)
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-primary-black">
        <Sidebar role="retailer" />
        <div className="ml-64 pt-16">
          <div className="p-6 max-w-7xl mx-auto">
            <div className="animate-pulse space-y-4">
              <div className="h-8 bg-primary-gray rounded w-1/4"></div>
              <div className="h-64 bg-primary-gray rounded"></div>
            </div>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-primary-black">
      <Sidebar role="retailer" />
      <div className="ml-64 pt-16">
        <div className="p-6 max-w-7xl mx-auto">
          <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }} className="mb-8">
            <Link to="/retailer/products" className="flex items-center gap-2 text-text-secondary hover:text-accent-gold transition-colors mb-4">
              <ArrowLeft className="w-4 h-4" /> Back to Products
            </Link>
            <div className="flex items-center justify-between">
              <div>
                <h1 className="text-2xl font-bold text-white">Shopping Cart</h1>
                <p className="text-text-secondary mt-1">{cartItems.length} items in your cart</p>
              </div>
            </div>
          </motion.div>

          {cartItems.length === 0 ? (
            <div className="card text-center py-20">
              <ShoppingCart className="w-16 h-16 text-text-muted mx-auto mb-4" />
              <h3 className="text-xl font-semibold text-white mb-2">Your cart is empty</h3>
              <p className="text-text-secondary mb-6">Browse our products and add items to your cart</p>
              <Link to="/retailer/products" className="btn-primary">Browse Products</Link>
            </div>
          ) : (
            <div className="grid lg:grid-cols-3 gap-6">
              <div className="lg:col-span-2 space-y-4">
                {cartItems.map((item, i) => (
                  <motion.div key={item.id} initial={{ opacity: 0, x: -20 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: i * 0.1 }} className="card flex items-center gap-4">
                    <div className="w-20 h-20 bg-primary-black rounded-lg flex items-center justify-center flex-shrink-0">
                      <Zap className="w-8 h-8 text-accent-gold/40" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-accent-gold text-xs font-medium">{item.category}</p>
                      <h3 className="text-white font-semibold">{item.name}</h3>
                      <p className="text-text-muted text-sm">₹{item.price.toLocaleString()} per unit</p>
                    </div>
                    <div className="flex items-center gap-3 bg-primary-black rounded-lg p-1">
                      <button onClick={() => updateQuantity(item.id, -1)} className="w-8 h-8 flex items-center justify-center bg-primary-gray rounded hover:bg-accent-gold hover:text-primary-black transition-colors">
                        <Minus className="w-4 h-4" />
                      </button>
                      <span className="text-white font-medium w-8 text-center">{item.quantity}</span>
                      <button onClick={() => updateQuantity(item.id, 1)} className="w-8 h-8 flex items-center justify-center bg-primary-gray rounded hover:bg-accent-gold hover:text-primary-black transition-colors">
                        <Plus className="w-4 h-4" />
                      </button>
                    </div>
                    <div className="text-right min-w-[100px]">
                      <p className="text-white font-bold">₹{(item.price * item.quantity).toLocaleString()}</p>
                    </div>
                    <button onClick={() => removeItem(item.id)} className="p-2 text-text-muted hover:text-status-error transition-colors">
                      <Trash2 className="w-5 h-5" />
                    </button>
                  </motion.div>
                ))}
              </div>

              <div>
                <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="card sticky top-24">
                  <h2 className="text-lg font-semibold text-white mb-6">Order Summary</h2>
                  <div className="space-y-3 mb-6">
                    <div className="flex justify-between text-text-secondary">
                      <span>Subtotal</span>
                      <span>₹{subtotal.toLocaleString()}</span>
                    </div>
                    <div className="flex justify-between text-text-secondary">
                      <span>GST (18%)</span>
                      <span>₹{tax.toLocaleString()}</span>
                    </div>
                    <div className="flex justify-between text-text-secondary">
                      <span>Shipping</span>
                      <span className={shipping === 0 ? 'text-status-success' : ''}>
                        {shipping === 0 ? 'Free' : `₹${shipping.toLocaleString()}`}
                      </span>
                    </div>
                    {shipping > 0 && (
                      <p className="text-xs text-text-muted">Free shipping on orders above ₹50,000</p>
                    )}
                    <div className="border-t border-primary-gray/30 pt-3">
                      <div className="flex justify-between text-white font-bold text-lg">
                        <span>Total</span>
                        <span>₹{total.toLocaleString()}</span>
                      </div>
                    </div>
                  </div>

                  <div className="space-y-3 mb-6">
                    <div className="flex items-center gap-3 text-text-muted text-sm">
                      <Truck className="w-4 h-4 text-accent-gold" />
                      <span>Delivery within 3-5 business days</span>
                    </div>
                    <div className="flex items-center gap-3 text-text-muted text-sm">
                      <Shield className="w-4 h-4 text-accent-gold" />
                      <span>Secure payment processing</span>
                    </div>
                    <div className="flex items-center gap-3 text-text-muted text-sm">
                      <CreditCard className="w-4 h-4 text-accent-gold" />
                      <span>Credit/Debit card or UPI</span>
                    </div>
                  </div>

                  <button onClick={placeOrder} disabled={placingOrder} className="w-full btn-primary flex items-center justify-center gap-2 disabled:opacity-50">
                    {placingOrder ? (
                      <>
                        <div className="w-5 h-5 border-2 border-primary-black border-t-transparent rounded-full animate-spin" />
                        Placing Order...
                      </>
                    ) : (
                      <>
                        <CreditCard className="w-5 h-5" /> Place Order
                      </>
                    )}
                  </button>

                  <p className="text-center text-text-muted text-xs mt-4">
                    By placing this order, you agree to our Terms of Service
                  </p>
                </motion.div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

export default CartPage
