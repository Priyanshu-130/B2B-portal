import React, { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import { motion, AnimatePresence } from 'framer-motion'
import {
  Zap,
  Package,
  TrendingUp,
  Users,
  Shield,
  Truck,
  BarChart3,
  Clock,
  ChevronRight,
  Star,
  ArrowRight,
  MapPin,
  CheckCircle2,
  Phone,
  HelpCircle,
  ChevronDown,
  Search,
  Filter,
  Briefcase,
  FileText,
  Check,
  Plus,
  Minus,
  AlertCircle
} from 'lucide-react'
import Navbar from '../../components/common/Navbar'

const LandingPage = () => {
  const [activeFaq, setActiveFaq] = useState(null)
  
  // Public Catalog & Directory State
  const [products, setProducts] = useState([])
  const [loading, setLoading] = useState(true)
  const [selectedCategory, setSelectedCategory] = useState('All')
  const [searchQuery, setSearchQuery] = useState('')
  const [page, setPage] = useState(1)
  const [totalPages, setTotalPages] = useState(1)
  
  // Hero Tab State
  const [heroTab, setHeroTab] = useState('stock') // 'stock' or 'rfq'
  
  // Quote Modal State
  const [selectedProduct, setSelectedProduct] = useState(null)
  const [showQuoteModal, setShowQuoteModal] = useState(false)
  const [quoteSuccess, setQuoteSuccess] = useState(false)
  
  // RFQ Submission Form State (Shared for Quick & Modal RFQ)
  const [rfqForm, setRfqForm] = useState({
    productName: '',
    category: 'Inverter Batteries',
    quantity: '10',
    unit: 'Units',
    targetPrice: '',
    businessName: '',
    buyerName: '',
    phone: '',
    email: '',
    description: ''
  })
  
  const [formError, setFormError] = useState('')
  const [submittingRfq, setSubmittingRfq] = useState(false)

  const categories = [
    'All',
    'Inverter Batteries',
    'Ceiling Fans',
    'Stabilizers',
    'Wires & Cables',
    'Coolers',
    'Water Heaters',
    'UPS',
    'Solar Products',
    'Switches & Sockets',
    'LED Lights',
    'MCBs & Distribution Boards',
    'Other Appliances'
  ]

  const stats = [
    { value: '20+ Years', label: 'Wholesale Trust in Bihar' },
    { value: '500+', label: 'Active Retailers Partnered' },
    { value: '1,000+', label: 'Electrical SKUs Available' },
    { value: '24-Hour', label: 'Delivery Dispatch Guarantee' },
  ]

  const features = [
    {
      icon: Package,
      title: 'Genuine Brands & Direct Pricing',
      description: 'Authorized distributor of V-Guard and top brands. Get original products directly from factories at standard distributor wholesale margins.',
    },
    {
      icon: CheckCircle2,
      title: 'Real-time Stock Catalog',
      description: 'No more double-bookings or out-of-stock surprises. Log in to check real-time stock quantities of batteries, wires, and stabilizers instantly.',
    },
    {
      icon: Truck,
      title: 'Daily Logistics Route Supply',
      description: 'Dedicated transport delivery vehicles running daily routes across Muzaffarpur, Darbhanga, Hajipur, Samastipur, and Motihari directly to your shop.',
    },
    {
      icon: BarChart3,
      title: 'Digital Ledger & Invoicing',
      description: 'Access your transparent purchase ledger, credit details, pending bills, and download GST invoices directly from your digital account.',
    },
    {
      icon: Shield,
      title: 'Authorized Retailer Verification',
      description: 'Secure, protected accounts for verified retailers only. Rest easy knowing consumer retail prices are hidden from public search engines.',
    },
    {
      icon: Clock,
      title: 'Flexible Ordering 24/7',
      description: 'Place your bulk restocking orders at your convenience after closing your retail shop. We process and dispatch on the next morning transport.',
    },
  ]

  const testimonials = [
    {
      name: 'Manoj Kumar',
      role: 'Owner, Manoj Electricals (Mithanpura, Muzaffarpur)',
      content: 'Since we started ordering through the Shri Hari Agency portal, our shop inventory management is extremely simple. We check stock at night, place orders, and receive them on the next day vehicle!',
      rating: 5,
    },
    {
      name: 'Ramesh Singh',
      role: 'Proprietor, Singh Cables & Electronics (Darbhanga)',
      content: 'Genuine products and transparent wholesale rates. The digital ledger is extremely helpful for verifying our payments and credit bills without manual ledger diaries.',
      rating: 5,
    },
    {
      name: 'Asha Devi',
      role: 'Managing Partner, Devi Light House (Hajipur)',
      content: 'The V-Guard battery and stabilizer stock levels are always updated. Best distributor portal in North Bihar — makes retail ordering extremely professional and transparent!',
      rating: 5,
    },
  ]

  const faqs = [
    {
      question: 'How do I register as an authorized retailer?',
      answer: 'Click on "Create Account" or "Get Started" and submit your business name, GST number (optional), address, and contact details. Our verification team will review your local retail shop credentials and activate your wholesale access within 2-4 hours.'
    },
    {
      question: 'What is the minimum order quantity (MOQ) for shop delivery?',
      answer: 'For direct shop transport route delivery in North Bihar, the minimum order value is Rs. 15,000. Smaller orders can be placed for direct self-pickup from our central Zeromile warehouse in Muzaffarpur.'
    },
    {
      question: 'Do you offer credit facilities for retail partners?',
      answer: 'Yes, we provide transparent credit cycles based on your purchase history, volume, and repayment terms. You can view your real-time outstanding credit, invoice due dates, and billing ledger directly inside your retail portal.'
    },
    {
      question: 'Which brand dealerships do you hold?',
      answer: 'We are authorized wholesale distributors of V-Guard (cables, stabilizers, inverters, storage heaters, fans, solar panels, and modular switches), and several other leading modular switch and electrical appliance brands.'
    }
  ]

  // Fetch Public Catalog from Backend API
  const fetchPublicProducts = async () => {
    try {
      setLoading(true)
      const baseUrl = import.meta.env.VITE_API_URL || 'http://localhost:5000/api'
      const categoryQuery = selectedCategory === 'All' ? '' : `&category=${encodeURIComponent(selectedCategory)}`
      const searchParam = searchQuery ? `&search=${encodeURIComponent(searchQuery)}` : ''
      
      const response = await fetch(`${baseUrl}/products/public?page=${page}&limit=8${categoryQuery}${searchParam}`)
      const data = await response.json()
      
      if (response.ok && data.products) {
        setProducts(data.products)
        setTotalPages(data.totalPages || 1)
      } else {
        setProducts([])
      }
    } catch (error) {
      console.error('Error fetching products:', error)
      setProducts([])
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchPublicProducts()
  }, [selectedCategory, searchQuery, page])

  // Get pricing dynamically with wholesale tier volume slabs
  const getPricingTier = (basePrice, quantity) => {
    const qty = Number(quantity) || 1
    if (qty >= 50) return { price: Math.round(basePrice * 0.9), discount: '10% B2B Bulk Discount Applied' }
    if (qty >= 10) return { price: Math.round(basePrice * 0.95), discount: '5% Volume Discount Applied' }
    return { price: basePrice, discount: '' }
  }

  // Handle Instant Quote Button Click
  const handleGetBestPrice = (product) => {
    setSelectedProduct(product)
    setRfqForm({
      ...rfqForm,
      productName: product.name,
      category: product.category,
      quantity: '10',
      targetPrice: Math.round(product.price * 0.9).toString() // Pre-fill with a bulk suggestion
    })
    setFormError('')
    setQuoteSuccess(false)
    setShowQuoteModal(true)
  }

  // Handle Input Changes
  const handleInputChange = (e) => {
    const { name, value } = e.target
    setRfqForm(prev => ({
      ...prev,
      [name]: value
    }))
  }

  // Submit Lead/RFQ
  const handleRfqSubmit = async (e) => {
    e.preventDefault()
    setFormError('')
    
    // Validations
    if (!rfqForm.productName.trim()) return setFormError('Product Name / Requirement is required.')
    if (!rfqForm.businessName.trim()) return setFormError('Business / Shop Name is required.')
    if (!rfqForm.buyerName.trim()) return setFormError('Contact Person Name is required.')
    if (!rfqForm.phone.trim()) return setFormError('Contact Mobile Number is required.')
    if (rfqForm.phone.length < 10) return setFormError('Please enter a valid 10-digit mobile number.')
    
    try {
      setSubmittingRfq(true)
      const baseUrl = import.meta.env.VITE_API_URL || 'http://localhost:5000/api'
      
      const payload = {
        productId: selectedProduct?._id || undefined,
        productName: rfqForm.productName,
        category: rfqForm.category,
        quantity: Number(rfqForm.quantity) || 1,
        unit: rfqForm.unit,
        targetPrice: rfqForm.targetPrice ? Number(rfqForm.targetPrice) : undefined,
        businessName: rfqForm.businessName,
        buyerName: rfqForm.buyerName,
        phone: rfqForm.phone,
        email: rfqForm.email,
        description: rfqForm.description
      }

      // Check if user is authenticated to attach token
      const token = localStorage.getItem('token')
      const headers = { 'Content-Type': 'application/json' }
      if (token) {
        headers['Authorization'] = `Bearer ${token}`
      }

      const response = await fetch(`${baseUrl}/requirements/public`, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload)
      })

      if (response.ok) {
        setQuoteSuccess(true)
        // Reset Form
        setRfqForm({
          productName: '',
          category: 'Inverter Batteries',
          quantity: '10',
          unit: 'Units',
          targetPrice: '',
          businessName: '',
          buyerName: '',
          phone: '',
          email: '',
          description: ''
        })
        setSelectedProduct(null)
      } else {
        const errData = await response.json()
        setFormError(errData.message || 'Failed to submit requirement. Please try again.')
      }
    } catch (error) {
      setFormError('Network error. Please check your connection and try again.')
    } finally {
      setSubmittingRfq(false)
    }
  }

  return (
    <div className="min-h-screen bg-primary-black text-white">
      <Navbar />

      {/* Hero Section */}
      <section className="pt-32 pb-20 px-4 sm:px-6 lg:px-8">
        <div className="max-w-7xl mx-auto">
          <div className="grid lg:grid-cols-2 gap-12 items-center">
            
            {/* Title Column */}
            <motion.div
              initial={{ opacity: 0, x: -30 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.6 }}
            >
              <div className="inline-flex items-center gap-2 bg-accent-gold/10 border border-accent-gold/20 rounded-full px-4 py-2 mb-6">
                <MapPin className="w-4 h-4 text-accent-gold" />
                <span className="text-accent-gold text-sm font-medium">Authorized B2B Wholesale Distributor | Zeromile, Muzaffarpur</span>
              </div>
              <h1 className="text-4xl sm:text-5xl lg:text-6xl font-bold leading-tight mb-6">
                Welcome to{' '}
                <span className="text-gradient">Shri Hari Agency</span>
              </h1>
              <p className="text-text-secondary text-lg mb-8 max-w-lg">
                North Bihar's premier IndiaMART-certified bulk electrical supplier. Get real-time stock access, custom volume negotiation, and daily door-step transport route deliveries directly to your shop.
              </p>
              <div className="flex flex-wrap gap-4">
                <a href="#marketplace" className="btn-primary inline-flex items-center gap-2">
                  Browse Marketplace Catalog
                  <ArrowRight className="w-4 h-4" />
                </a>
                <Link to="/login" className="btn-secondary">
                  Retailer Member Login
                </Link>
              </div>
            </motion.div>

            {/* Interactive Card/RFQ Widget Column */}
            <motion.div
              initial={{ opacity: 0, x: 30 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.6, delay: 0.2 }}
              className="relative"
            >
              <div className="relative bg-primary-dark rounded-2xl border border-primary-gray/30 p-6 shadow-glow-lg overflow-hidden">
                
                {/* Visual Tab Toggles */}
                <div className="flex border-b border-primary-gray/30 mb-6">
                  <button
                    onClick={() => setHeroTab('stock')}
                    className={`flex-1 pb-3 text-sm font-semibold flex items-center justify-center gap-2 transition-all ${
                      heroTab === 'stock' ? 'border-b-2 border-accent-gold text-accent-gold' : 'text-text-muted hover:text-white'
                    }`}
                  >
                    <Package className="w-4 h-4" />
                    Live Fast-Moving Stock
                  </button>
                  <button
                    onClick={() => setHeroTab('rfq')}
                    className={`flex-1 pb-3 text-sm font-semibold flex items-center justify-center gap-2 transition-all ${
                      heroTab === 'rfq' ? 'border-b-2 border-accent-gold text-accent-gold' : 'text-text-muted hover:text-white'
                    }`}
                  >
                    <Zap className="w-4 h-4" />
                    Post Buy Requirement (RFQ)
                  </button>
                </div>

                {/* Content based on tab */}
                {heroTab === 'stock' ? (
                  <div>
                    <div className="flex items-center justify-between mb-4">
                      <div className="flex items-center gap-2">
                        <span className="w-2.5 h-2.5 bg-status-success rounded-full animate-ping"></span>
                        <p className="text-white text-xs font-semibold uppercase tracking-wider">Fast Moving Stock Status</p>
                      </div>
                      <span className="text-[10px] text-accent-gold bg-accent-gold/5 px-2 py-0.5 rounded border border-accent-gold/10">Updated Live</span>
                    </div>

                    <div className="space-y-3 mb-6">
                      {[
                        { item: 'V-Guard Prime L150 Battery', stock: '45 Units Available', status: 'Good Stock' },
                        { item: 'V-Guard VG 400 Stabilizer', stock: '8 Units Left', status: 'Low Stock' },
                        { item: 'V-Guard Wires 1.5 sq mm', stock: '200 Coils Available', status: 'In Stock' },
                        { item: 'V-Guard Romanzo Modular Switch', stock: '1200 Units Available', status: 'In Stock' }
                      ].map((stockItem, i) => (
                        <div key={i} className="flex items-center justify-between py-2.5 border-b border-primary-gray/10 last:border-0">
                          <div>
                            <p className="text-white text-sm font-medium">{stockItem.item}</p>
                            <p className="text-text-muted text-xs">{stockItem.stock}</p>
                          </div>
                          <span className={`text-[10px] px-2.5 py-1 rounded-full ${
                            stockItem.status === 'Low Stock' ? 'bg-status-warning/10 text-status-warning' : 'bg-status-success/10 text-status-success'
                          }`}>
                            {stockItem.status}
                          </span>
                        </div>
                      ))}
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div className="bg-primary-black rounded-lg p-3 border border-primary-gray/10 text-center">
                        <p className="text-text-muted text-[10px] uppercase">Route Dispatch</p>
                        <p className="text-white text-sm font-bold mt-1">Daily 9:00 AM</p>
                      </div>
                      <div className="bg-primary-black rounded-lg p-3 border border-primary-gray/10 text-center">
                        <p className="text-text-muted text-[10px] uppercase">Min. Wholesale Order</p>
                        <p className="text-accent-gold text-sm font-bold mt-1">Rs. 15,000</p>
                      </div>
                    </div>
                  </div>
                ) : (
                  // Quick RFQ Form
                  <form onSubmit={handleRfqSubmit} className="space-y-4">
                    <p className="text-text-secondary text-xs leading-relaxed mb-1">
                      Can't find a specific product? Post your requirement here, and our sales desk will generate a customized quote for you instantly.
                    </p>
                    
                    {formError && (
                      <div className="flex items-center gap-2 bg-status-error/10 border border-status-error/20 rounded-lg p-3 text-status-error text-xs">
                        <AlertCircle className="w-4 h-4 flex-shrink-0" />
                        <span>{formError}</span>
                      </div>
                    )}

                    {quoteSuccess ? (
                      <div className="text-center py-6">
                        <div className="w-12 h-12 bg-status-success/10 border border-status-success/20 rounded-full flex items-center justify-center mx-auto mb-3">
                          <Check className="w-6 h-6 text-status-success" />
                        </div>
                        <h4 className="text-white font-bold text-sm">Lead Posted Successfully!</h4>
                        <p className="text-text-muted text-xs mt-1">Shri Hari sales desk will call or WhatsApp you with quotes within 15 mins.</p>
                        <button
                          type="button"
                          onClick={() => setQuoteSuccess(false)}
                          className="mt-4 text-accent-gold text-xs font-semibold hover:underline"
                        >
                          Submit Another Requirement
                        </button>
                      </div>
                    ) : (
                      <>
                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <label className="text-[10px] text-text-secondary uppercase">Product Name *</label>
                            <input
                              type="text"
                              name="productName"
                              value={rfqForm.productName}
                              onChange={handleInputChange}
                              placeholder="e.g. 1.5sq mm wire"
                              className="w-full bg-primary-black border border-primary-gray rounded p-2 text-xs text-white focus:outline-none focus:border-accent-gold"
                            />
                          </div>
                          <div>
                            <label className="text-[10px] text-text-secondary uppercase">Category</label>
                            <select
                              name="category"
                              value={rfqForm.category}
                              onChange={handleInputChange}
                              className="w-full bg-primary-black border border-primary-gray rounded p-2 text-xs text-white focus:outline-none focus:border-accent-gold"
                            >
                              {categories.filter(c => c !== 'All').map(cat => (
                                <option key={cat} value={cat}>{cat}</option>
                              ))}
                            </select>
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <label className="text-[10px] text-text-secondary uppercase">Estimated Qty *</label>
                            <div className="flex">
                              <input
                                type="number"
                                name="quantity"
                                value={rfqForm.quantity}
                                onChange={handleInputChange}
                                min="1"
                                className="w-2/3 bg-primary-black border border-primary-gray border-r-0 rounded-l p-2 text-xs text-white focus:outline-none focus:border-accent-gold"
                              />
                              <select
                                name="unit"
                                value={rfqForm.unit}
                                onChange={handleInputChange}
                                className="w-1/3 bg-primary-black border border-primary-gray rounded-r p-2 text-xs text-white focus:outline-none focus:border-accent-gold"
                              >
                                <option value="Units">Units</option>
                                <option value="Coils">Coils</option>
                                <option value="Boxes">Boxes</option>
                                <option value="Sets">Sets</option>
                              </select>
                            </div>
                          </div>
                          <div>
                            <label className="text-[10px] text-text-secondary uppercase">Target Price (Optional, INR/Unit)</label>
                            <input
                              type="number"
                              name="targetPrice"
                              value={rfqForm.targetPrice}
                              onChange={handleInputChange}
                              placeholder="Target Price"
                              className="w-full bg-primary-black border border-primary-gray rounded p-2 text-xs text-white focus:outline-none focus:border-accent-gold"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <label className="text-[10px] text-text-secondary uppercase">Shop / Business Name *</label>
                            <input
                              type="text"
                              name="businessName"
                              value={rfqForm.businessName}
                              onChange={handleInputChange}
                              placeholder="Shop Name"
                              className="w-full bg-primary-black border border-primary-gray rounded p-2 text-xs text-white focus:outline-none focus:border-accent-gold"
                            />
                          </div>
                          <div>
                            <label className="text-[10px] text-text-secondary uppercase">Your Name *</label>
                            <input
                              type="text"
                              name="buyerName"
                              value={rfqForm.buyerName}
                              onChange={handleInputChange}
                              placeholder="Contact Person"
                              className="w-full bg-primary-black border border-primary-gray rounded p-2 text-xs text-white focus:outline-none focus:border-accent-gold"
                            />
                          </div>
                        </div>

                        <div>
                          <label className="text-[10px] text-text-secondary uppercase">Mobile Number *</label>
                          <input
                            type="tel"
                            name="phone"
                            value={rfqForm.phone}
                            onChange={handleInputChange}
                            placeholder="10-digit mobile"
                            className="w-full bg-primary-black border border-primary-gray rounded p-2 text-xs text-white focus:outline-none focus:border-accent-gold"
                          />
                        </div>

                        <button
                          type="submit"
                          disabled={submittingRfq}
                          className="w-full bg-accent-gold hover:bg-accent-deepgold text-primary-black text-xs font-bold py-2.5 rounded transition-all flex items-center justify-center gap-1.5 disabled:opacity-50"
                        >
                          {submittingRfq ? (
                            <span className="w-4 h-4 border-2 border-primary-black border-t-transparent rounded-full animate-spin"></span>
                          ) : (
                            <>
                              <Zap className="w-3.5 h-3.5 fill-current" />
                              Get Best Wholesaler Price Quotes
                            </>
                          )}
                        </button>
                      </>
                    )}
                  </form>
                )}
              </div>
            </motion.div>
          </div>
        </div>
      </section>

      {/* Stats Section */}
      <section className="py-16 border-y border-primary-gray/20 bg-primary-dark/20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-8">
            {stats.map((stat, i) => (
              <motion.div
                key={i}
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ delay: i * 0.1 }}
                className="text-center"
              >
                <p className="text-3xl sm:text-4xl font-bold text-accent-gold">{stat.value}</p>
                <p className="text-text-secondary mt-2 text-sm sm:text-base">{stat.label}</p>
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      {/* B2B Marketplace Catalog Section */}
      <section id="marketplace" className="py-20 px-4 sm:px-6 lg:px-8 bg-primary-dark/30 scroll-mt-16">
        <div className="max-w-7xl mx-auto">
          
          <div className="text-center mb-12">
            <h2 className="text-3xl sm:text-4xl font-bold mb-4">
              Browse Wholesale <span className="text-gradient">Marketplace Directory</span>
            </h2>
            <p className="text-text-secondary max-w-2xl mx-auto text-sm sm:text-base">
              Search Shri Hari wholesale catalog publicly. Click "Get Best Price" to instantly submit a lead and secure customized dealer volume pricing quotes.
            </p>
          </div>

          {/* Search and Filters Layout */}
          <div className="bg-primary-dark rounded-xl border border-primary-gray/30 p-6 mb-8 flex flex-col md:flex-row gap-4 items-center justify-between">
            
            {/* Category Select Scroller */}
            <div className="w-full md:w-auto flex items-center gap-2 overflow-x-auto pb-2 md:pb-0 scrollbar-thin">
              <Filter className="w-4 h-4 text-accent-gold flex-shrink-0" />
              <div className="flex gap-2">
                {categories.slice(0, 7).map((cat) => (
                  <button
                    key={cat}
                    onClick={() => {
                      setSelectedCategory(cat)
                      setPage(1)
                    }}
                    className={`text-xs px-3.5 py-1.5 rounded-full border transition-all flex-shrink-0 ${
                      selectedCategory === cat
                        ? 'bg-accent-gold border-accent-gold text-primary-black font-semibold'
                        : 'border-primary-gray hover:border-white text-text-secondary'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
                {categories.length > 7 && (
                  <select
                    value={categories.includes(selectedCategory) && categories.indexOf(selectedCategory) >= 7 ? selectedCategory : 'More'}
                    onChange={(e) => {
                      if (e.target.value !== 'More') {
                        setSelectedCategory(e.target.value)
                        setPage(1)
                      }
                    }}
                    className={`text-xs px-3 py-1.5 rounded-full border bg-transparent text-text-secondary focus:outline-none ${
                      categories.indexOf(selectedCategory) >= 7
                        ? 'bg-accent-gold border-accent-gold text-primary-black font-semibold'
                        : 'border-primary-gray hover:border-white'
                    }`}
                  >
                    <option value="More" disabled>More Categories</option>
                    {categories.slice(7).map((cat) => (
                      <option key={cat} value={cat} className="bg-primary-dark text-white">{cat}</option>
                    ))}
                  </select>
                )}
              </div>
            </div>

            {/* Search Input */}
            <div className="w-full md:w-72 relative">
              <Search className="w-4 h-4 text-text-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Search products or category..."
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value)
                  setPage(1)
                }}
                className="w-full bg-primary-black border border-primary-gray/70 rounded-full pl-10 pr-4 py-2 text-sm text-white placeholder-text-muted focus:outline-none focus:border-accent-gold"
              />
            </div>
          </div>

          {/* Product Grid Render */}
          {loading ? (
            <div className="grid md:grid-cols-4 gap-6">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="animate-pulse bg-primary-dark rounded-xl border border-primary-gray/20 h-80 flex flex-col justify-between p-4">
                  <div className="w-full h-40 bg-primary-gray/40 rounded-lg"></div>
                  <div className="h-4 bg-primary-gray/40 rounded w-3/4 mt-4"></div>
                  <div className="h-3 bg-primary-gray/40 rounded w-1/2 mt-2"></div>
                  <div className="h-8 bg-primary-gray/40 rounded w-full mt-6"></div>
                </div>
              ))}
            </div>
          ) : products.length === 0 ? (
            <div className="text-center py-16 bg-primary-dark/20 border border-primary-gray/10 rounded-xl">
              <Package className="w-12 h-12 text-text-muted mx-auto mb-3" />
              <h3 className="text-lg font-semibold">No products found</h3>
              <p className="text-text-muted text-sm mt-1">Try expanding your search query or choosing another category.</p>
            </div>
          ) : (
            <>
              <div className="grid md:grid-cols-4 gap-6 mb-10">
                {products.map((prod) => (
                  <motion.div
                    key={prod._id}
                    layoutId={`prod-card-${prod._id}`}
                    className="bg-primary-dark rounded-xl border border-primary-gray/30 overflow-hidden flex flex-col justify-between card-hover"
                  >
                    <div>
                      {/* Product Image */}
                      <div className="h-44 bg-primary-black relative overflow-hidden flex items-center justify-center border-b border-primary-gray/20">
                        {prod.image ? (
                          <img
                            src={prod.image}
                            alt={prod.name}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <Package className="w-12 h-12 text-primary-gray" />
                        )}
                        <span className="text-[10px] uppercase font-bold text-accent-gold bg-accent-gold/10 px-2 py-0.5 rounded border border-accent-gold/20 absolute top-3 left-3">
                          {prod.category}
                        </span>
                      </div>

                      {/* Info */}
                      <div className="p-4">
                        <h4 className="text-white font-semibold text-sm line-clamp-1">{prod.name}</h4>
                        <p className="text-text-muted text-xs mt-1 line-clamp-2 min-h-[2rem]">{prod.specs || prod.description || 'Premium B2B wholesale item.'}</p>
                        
                        {/* Price Breaks Showcase */}
                        <div className="mt-3.5 bg-primary-black/40 rounded-lg p-2.5 border border-primary-gray/10 space-y-1">
                          <div className="flex justify-between text-xs">
                            <span className="text-text-secondary">Wholesale Rate:</span>
                            <span className="text-white font-bold">Rs. {prod.price.toLocaleString()}</span>
                          </div>
                          <div className="flex justify-between text-[10px] text-status-success font-medium">
                            <span>10-49 units (5% off):</span>
                            <span>Rs. {Math.round(prod.price * 0.95).toLocaleString()}</span>
                          </div>
                          <div className="flex justify-between text-[10px] text-accent-gold font-bold">
                            <span>50+ units (10% off):</span>
                            <span>Rs. {Math.round(prod.price * 0.9).toLocaleString()}</span>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Get Best Price Action */}
                    <div className="p-4 pt-0">
                      <button
                        onClick={() => handleGetBestPrice(prod)}
                        className="w-full bg-accent-gold hover:bg-accent-deepgold text-primary-black text-xs font-bold py-2 px-3 rounded transition-all flex items-center justify-center gap-1"
                      >
                        <Zap className="w-3.5 h-3.5 fill-current" />
                        Get Best Price Quotes
                      </button>
                    </div>
                  </motion.div>
                ))}
              </div>

              {/* Pagination */}
              {totalPages > 1 && (
                <div className="flex justify-center items-center gap-4">
                  <button
                    disabled={page === 1}
                    onClick={() => setPage(page - 1)}
                    className="px-4 py-2 rounded border border-primary-gray hover:border-white text-xs disabled:opacity-30 disabled:hover:border-primary-gray"
                  >
                    Previous
                  </button>
                  <span className="text-xs text-text-secondary">Page {page} of {totalPages}</span>
                  <button
                    disabled={page === totalPages}
                    onClick={() => setPage(page + 1)}
                    className="px-4 py-2 rounded border border-primary-gray hover:border-white text-xs disabled:opacity-30 disabled:hover:border-primary-gray"
                  >
                    Next
                  </button>
                </div>
              )}
            </>
          )}

        </div>
      </section>

      {/* Features Section */}
      <section id="features" className="py-20 px-4 sm:px-6 lg:px-8">
        <div className="max-w-7xl mx-auto">
          <div className="text-center mb-16">
            <h2 className="text-3xl sm:text-4xl font-bold mb-4">
              Wholesale Ordering <span className="text-gradient">Made Effortless</span>
            </h2>
            <p className="text-text-secondary max-w-2xl mx-auto">
              Modern digital tools customized specifically for local retail shop owners in Bihar to save travel time, check stocks, and maximize electrical store profits.
            </p>
          </div>

          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
            {features.map((feature, i) => (
              <motion.div
                key={i}
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ delay: i * 0.1 }}
                className="card card-hover"
              >
                <div className="w-12 h-12 bg-accent-gold/10 rounded-lg flex items-center justify-center mb-4">
                  <feature.icon className="w-6 h-6 text-accent-gold" />
                </div>
                <h3 className="text-lg font-semibold text-white mb-2">{feature.title}</h3>
                <p className="text-text-secondary text-sm leading-relaxed">{feature.description}</p>
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      {/* Solutions / Network Section */}
      <section id="solutions" className="py-20 px-4 sm:px-6 lg:px-8 bg-primary-dark/50">
        <div className="max-w-7xl mx-auto">
          <div className="grid lg:grid-cols-2 gap-12 items-center">
            
            {/* Coverage Routes Column */}
            <motion.div
              initial={{ opacity: 0, x: -30 }}
              whileInView={{ opacity: 1, x: 0 }}
              viewport={{ once: true }}
            >
              <h2 className="text-3xl sm:text-4xl font-bold mb-6">
                Serving Retailers Across <span className="text-gradient">North Bihar</span>
              </h2>
              <p className="text-text-secondary text-base mb-6 leading-relaxed">
                Our daily wholesale delivery vehicles leave from our central Zeromile warehouse in Muzaffarpur, running dedicated logistics routes to ensure doorstep supply and minimal transit delay for your store.
              </p>
              <div className="space-y-5">
                {[
                  { route: 'Muzaffarpur Local Route', coverage: 'Mithanpura, Gobarsahi, Club Road, Bairia, Sikandarpur, Kanti' },
                  { route: 'Darbhanga & Madhubani Route', coverage: 'Laheriasarai, Donar Chowk, Madhubani Main Bazar' },
                  { route: 'Sitamarhi & Sheohar Route', coverage: 'Mehsaul Chowk, Dumra Road, Sheohar Market' },
                  { route: 'Hajipur & Sonpur Route', coverage: 'Anwarpur, Station Road, Sonpur Bazar' },
                  { route: 'Samastipur & Begusarai Route', coverage: 'Tajpur Road, Mohanpur Chowk, Begusarai Local' }
                ].map((item, i) => (
                  <div key={i} className="flex items-start gap-3">
                    <div className="w-5 h-5 bg-accent-gold/20 rounded-full flex items-center justify-center mt-1 flex-shrink-0">
                      <ChevronRight className="w-3 h-3 text-accent-gold" />
                    </div>
                    <div>
                      <p className="text-white font-medium text-base">{item.route}</p>
                      <p className="text-text-muted text-sm mt-0.5">{item.coverage}</p>
                    </div>
                  </div>
                ))}
              </div>
            </motion.div>

            {/* Active Dealer Brands Column */}
            <motion.div
              initial={{ opacity: 0, x: 30 }}
              whileInView={{ opacity: 1, x: 0 }}
              viewport={{ once: true }}
              className="bg-primary-dark rounded-2xl border border-primary-gray/30 p-6"
            >
              <div className="flex items-center justify-between mb-6">
                <h3 className="text-white font-semibold">Active Dealer Brands</h3>
                <span className="text-accent-gold text-xs bg-accent-gold/10 px-2 py-0.5 rounded border border-accent-gold/20">Genuine Dealers</span>
              </div>

              <div className="space-y-4">
                {[
                  { name: 'V-Guard Inverter Batteries', stock: 'Authorized Stockist', status: 'Active' },
                  { name: 'V-Guard Wires & Cables', stock: 'Exclusive Distributing Hub', status: 'Active' },
                  { name: 'V-Guard Stabilizers (AC & TV)', stock: 'Primary Bihar Wholesaler', status: 'Active' },
                  { name: 'V-Guard Ceiling Fans & Coolers', stock: 'Premium Retail Supplier', status: 'Active' },
                  { name: 'Modular Switches & MCBs', stock: 'Bulk Distribution Hub', status: 'Active' },
                ].map((item, i) => (
                  <div key={i} className="bg-primary-black rounded-lg p-4 border border-primary-gray/10">
                    <div className="flex items-center justify-between">
                      <span className="text-white text-sm font-semibold">{item.name}</span>
                      <span className="text-xs px-2.5 py-0.5 rounded-full bg-status-success/10 text-status-success font-medium">
                        {item.status}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-xs text-text-secondary mt-2">
                      <span>Role: {item.stock}</span>
                      <span className="text-accent-gold font-medium">Direct Factory Pricing</span>
                    </div>
                  </div>
                ))}
              </div>
            </motion.div>
          </div>
        </div>
      </section>

      {/* Testimonials */}
      <section className="py-20 px-4 sm:px-6 lg:px-8">
        <div className="max-w-7xl mx-auto">
          <div className="text-center mb-16">
            <h2 className="text-3xl sm:text-4xl font-bold mb-4">
              What Our Partner <span className="text-gradient">Retailers Say</span>
            </h2>
            <p className="text-text-secondary">Read actual experiences from electrical hardware shop owners in Bihar</p>
          </div>

          <div className="grid md:grid-cols-3 gap-6">
            {testimonials.map((testimonial, i) => (
              <motion.div
                key={i}
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ delay: i * 0.1 }}
                className="card border border-primary-gray/20 bg-primary-dark/20 p-6 flex flex-col justify-between"
              >
                <div>
                  <div className="flex gap-1 mb-4">
                    {Array.from({ length: testimonial.rating }).map((_, j) => (
                      <Star key={j} className="w-4 h-4 text-accent-gold fill-accent-gold" />
                    ))}
                  </div>
                  <p className="text-text-secondary mb-6 italic text-sm leading-relaxed">"{testimonial.content}"</p>
                </div>
                <div className="flex items-center gap-3 pt-4 border-t border-primary-gray/15">
                  <div className="w-10 h-10 bg-accent-gold/25 rounded-full flex items-center justify-center text-accent-gold font-bold">
                    {testimonial.name[0]}
                  </div>
                  <div>
                    <p className="text-white text-sm font-semibold">{testimonial.name}</p>
                    <p className="text-text-muted text-xs">{testimonial.role}</p>
                  </div>
                </div>
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      {/* FAQ Section */}
      <section className="py-20 px-4 sm:px-6 lg:px-8 bg-primary-dark/30 border-t border-primary-gray/10">
        <div className="max-w-4xl mx-auto">
          <div className="text-center mb-12">
            <h2 className="text-3xl sm:text-4xl font-bold mb-4">
              Frequently Asked <span className="text-gradient">Questions</span>
            </h2>
            <p className="text-text-secondary">Everything you need to know about joining our wholesale retail network</p>
          </div>

          <div className="space-y-4">
            {faqs.map((faq, i) => {
              const isOpen = activeFaq === i
              return (
                <div key={i} className="bg-primary-dark rounded-xl border border-primary-gray/20 overflow-hidden transition-all duration-300">
                  <button
                    onClick={() => setActiveFaq(isOpen ? null : i)}
                    className="w-full flex items-center justify-between p-5 text-left text-white hover:bg-primary-black/40 transition-colors"
                  >
                    <span className="font-semibold text-sm sm:text-base flex items-center gap-2.5">
                      <HelpCircle className="w-4 h-4 text-accent-gold flex-shrink-0" />
                      {faq.question}
                    </span>
                    <ChevronDown className={`w-4 h-4 text-text-muted transition-transform duration-300 ${isOpen ? 'rotate-180 text-accent-gold' : ''}`} />
                  </button>
                  <AnimatePresence>
                    {isOpen && (
                      <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.25 }}
                      >
                        <div className="p-5 pt-0 border-t border-primary-gray/10 text-text-secondary text-sm sm:text-base leading-relaxed bg-primary-black/10">
                          {faq.answer}
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              )
            })}
          </div>
        </div>
      </section>

      {/* CTA Section */}
      <section className="py-20 px-4 sm:px-6 lg:px-8">
        <div className="max-w-4xl mx-auto text-center">
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            className="bg-primary-dark rounded-2xl border border-primary-gray/30 p-10 sm:p-12 shadow-glow-lg"
          >
            <h2 className="text-2xl sm:text-4xl font-bold mb-4">
              Ready to Upgrade Your <span className="text-gradient">Wholesale Ordering</span>?
            </h2>
            <p className="text-text-secondary mb-8 max-w-xl mx-auto text-sm sm:text-base">
              Apply for an authorized distributor account today. Restock your electrical store directly from your mobile or laptop, and enjoy same-day logistics route dispatches.
            </p>
            <div className="flex flex-wrap justify-center gap-4">
              <Link to="/login" className="btn-primary inline-flex items-center gap-2">
                Partner Retailer Login
                <ArrowRight className="w-4 h-4" />
              </Link>
              <Link to="/signup" className="btn-secondary">
                Register New Shop Account
              </Link>
            </div>
          </motion.div>
        </div>
      </section>

      {/* Footer */}
      <footer id="contact" className="border-t border-primary-gray/20 py-12 px-4 sm:px-6 lg:px-8 bg-primary-black">
        <div className="max-w-7xl mx-auto">
          <div className="grid md:grid-cols-4 gap-8 mb-8">
            <div>
              <div className="flex items-center gap-2 mb-4">
                <div className="w-8 h-8 bg-accent-gold rounded-lg flex items-center justify-center">
                  <Zap className="w-5 h-5 text-primary-black" />
                </div>
                <span className="text-lg font-bold text-white">Shri Hari Agency</span>
              </div>
              <p className="text-text-muted text-sm mb-3">
                The complete B2B management platform for electrical wholesalers and retailers.
              </p>
              <p className="text-text-secondary text-xs flex items-center gap-1.5 hover:text-accent-gold transition-colors duration-300">
                📍 Zeromile, Muzaffarpur, Bihar - 842001
              </p>
            </div>
            <div>
              <h4 className="text-white font-semibold mb-4">Brands Supplied</h4>
              <ul className="space-y-2 text-text-muted text-sm">
                <li>V-Guard Inverters & Batteries</li>
                <li>V-Guard FR Wires & Cables</li>
                <li>V-Guard Smart Stabilizers</li>
                <li>Ceiling Fans & Coolers</li>
              </ul>
            </div>
            <div>
              <h4 className="text-white font-semibold mb-4">Warehouse Details</h4>
              <ul className="space-y-2 text-text-muted text-sm">
                <li>Zeromile Bypass Road, Muz</li>
                <li>Open: 9:00 AM - 8:00 PM</li>
                <li>Closed: Sunday</li>
                <li>Daily Dispatches: 9:00 AM</li>
              </ul>
            </div>
            <div>
              <h4 className="text-white font-semibold mb-4">Retailer Support</h4>
              <p className="text-text-muted text-sm mb-2">Need assistance with your bulk order or outstanding statements?</p>
              <div className="flex items-center gap-2 text-accent-gold hover:text-accent-deepgold transition-colors text-sm font-medium">
                <Phone className="w-4 h-4" />
                <span>+91 98765 43210</span>
              </div>
            </div>
          </div>
          <div className="border-t border-primary-gray/20 pt-8 flex flex-col md:flex-row justify-between items-center gap-4">
            <p className="text-text-muted text-sm">
              © 2026 Shri Hari Agency. All rights reserved.
            </p>
            <div className="flex gap-6 text-text-muted text-sm">
              <span>GSTIN: 10AAAAA0000A1Z1 (Demo)</span>
              <span>Bihar Distributor Network</span>
            </div>
          </div>
        </div>
      </footer>

      {/* Quote / RFQ Modal Overlay */}
      <AnimatePresence>
        {showQuoteModal && selectedProduct && (
          <div className="fixed inset-0 z-50 flex items-center justify-center px-4">
            {/* Backdrop */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 0.6 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowQuoteModal(false)}
              className="absolute inset-0 bg-black"
            ></motion.div>

            {/* Modal Box */}
            <motion.div
              initial={{ opacity: 0, scale: 0.9, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.9, y: 20 }}
              className="bg-primary-dark border border-primary-gray/50 rounded-2xl w-full max-w-lg p-6 relative z-10 shadow-glow-lg overflow-y-auto max-h-[90vh]"
            >
              <div className="flex justify-between items-center border-b border-primary-gray/20 pb-4 mb-4">
                <h3 className="text-lg font-bold text-white flex items-center gap-2">
                  <Zap className="w-5 h-5 text-accent-gold fill-accent-gold" />
                  Get Best Price Quote
                </h3>
                <button
                  onClick={() => setShowQuoteModal(false)}
                  className="text-text-muted hover:text-white transition-colors"
                >
                  ✕
                </button>
              </div>

              {quoteSuccess ? (
                <div className="text-center py-8">
                  <div className="w-16 h-16 bg-status-success/10 border border-status-success/20 rounded-full flex items-center justify-center mx-auto mb-4 animate-bounce">
                    <Check className="w-8 h-8 text-status-success" />
                  </div>
                  <h4 className="text-xl font-bold text-white mb-2">Requirement Submitted!</h4>
                  <p className="text-text-secondary text-sm max-w-sm mx-auto">
                    We have captured your wholesale requirement for **{selectedProduct.name}**. Our team will respond with a custom dealer discount quote shortly.
                  </p>
                  <button
                    onClick={() => setShowQuoteModal(false)}
                    className="btn-primary mt-6 px-6"
                  >
                    Back to Catalog
                  </button>
                </div>
              ) : (
                <form onSubmit={handleRfqSubmit} className="space-y-4">
                  {formError && (
                    <div className="flex items-center gap-2 bg-status-error/10 border border-status-error/20 rounded-lg p-3 text-status-error text-xs">
                      <AlertCircle className="w-4 h-4 flex-shrink-0" />
                      <span>{formError}</span>
                    </div>
                  )}

                  {/* Product Header */}
                  <div className="bg-primary-black/60 rounded-xl p-3 border border-primary-gray/10 flex gap-3 items-center">
                    {selectedProduct.image && (
                      <img
                        src={selectedProduct.image}
                        alt={selectedProduct.name}
                        className="w-12 h-12 object-cover rounded"
                      />
                    )}
                    <div>
                      <p className="text-xs text-accent-gold uppercase font-bold tracking-wider">{selectedProduct.category}</p>
                      <p className="text-white text-sm font-semibold">{selectedProduct.name}</p>
                      <p className="text-text-muted text-[10px]">Standard Wholesale Price: Rs. {selectedProduct.price.toLocaleString()}/unit</p>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="text-[10px] text-text-secondary uppercase block mb-1">Quantity Needed *</label>
                      <div className="flex">
                        <input
                          type="number"
                          name="quantity"
                          min="1"
                          value={rfqForm.quantity}
                          onChange={handleInputChange}
                          className="w-2/3 bg-primary-black border border-primary-gray border-r-0 rounded-l p-2.5 text-sm text-white focus:outline-none focus:border-accent-gold"
                        />
                        <select
                          name="unit"
                          value={rfqForm.unit}
                          onChange={handleInputChange}
                          className="w-1/3 bg-primary-black border border-primary-gray rounded-r p-2 text-xs text-white focus:outline-none focus:border-accent-gold"
                        >
                          <option value="Units">Units</option>
                          <option value="Coils">Coils</option>
                          <option value="Boxes">Boxes</option>
                          <option value="Sets">Sets</option>
                        </select>
                      </div>
                    </div>
                    <div>
                      <label className="text-[10px] text-text-secondary uppercase block mb-1">Target Price (Optional, INR/Unit)</label>
                      <input
                        type="number"
                        name="targetPrice"
                        placeholder="e.g. 13500"
                        value={rfqForm.targetPrice}
                        onChange={handleInputChange}
                        className="w-full bg-primary-black border border-primary-gray rounded p-2.5 text-sm text-white focus:outline-none focus:border-accent-gold"
                      />
                    </div>
                  </div>

                  {/* Volume Break Alert Helper */}
                  {rfqForm.quantity && (
                    <div className="bg-primary-black/30 rounded-lg p-2.5 border border-primary-gray/10 text-xs text-text-secondary">
                      {Number(rfqForm.quantity) >= 50 ? (
                        <p className="text-accent-gold font-medium flex items-center gap-1.5">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Congrats! This quantity triggers our maximum **10% Bulk Dealer Discount**!
                        </p>
                      ) : Number(rfqForm.quantity) >= 10 ? (
                        <p className="text-status-success font-medium flex items-center gap-1.5">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Eligible for **5% Volume Wholesale discount**! Add {50 - Number(rfqForm.quantity)} more units for 10% off.
                        </p>
                      ) : (
                        <p className="text-text-muted">
                          Increase quantity to **10+** for 5% off, or **50+** units for 10% off custom dealer rates!
                        </p>
                      )}
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="text-[10px] text-text-secondary uppercase block mb-1">Shop / Business Name *</label>
                      <input
                        type="text"
                        name="businessName"
                        placeholder="e.g. Apex Wires"
                        value={rfqForm.businessName}
                        onChange={handleInputChange}
                        className="w-full bg-primary-black border border-primary-gray rounded p-2.5 text-sm text-white focus:outline-none focus:border-accent-gold"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-text-secondary uppercase block mb-1">Contact Name *</label>
                      <input
                        type="text"
                        name="buyerName"
                        placeholder="Your Name"
                        value={rfqForm.buyerName}
                        onChange={handleInputChange}
                        className="w-full bg-primary-black border border-primary-gray rounded p-2.5 text-sm text-white focus:outline-none focus:border-accent-gold"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="text-[10px] text-text-secondary uppercase block mb-1">Mobile Number *</label>
                      <input
                        type="tel"
                        name="phone"
                        placeholder="10-digit number"
                        value={rfqForm.phone}
                        onChange={handleInputChange}
                        className="w-full bg-primary-black border border-primary-gray rounded p-2.5 text-sm text-white focus:outline-none focus:border-accent-gold"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-text-secondary uppercase block mb-1">Email ID (Optional)</label>
                      <input
                        type="email"
                        name="email"
                        placeholder="email@example.com"
                        value={rfqForm.email}
                        onChange={handleInputChange}
                        className="w-full bg-primary-black border border-primary-gray rounded p-2.5 text-sm text-white focus:outline-none focus:border-accent-gold"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="text-[10px] text-text-secondary uppercase block mb-1">Additional Specifications</label>
                    <textarea
                      name="description"
                      rows="2"
                      placeholder="Specify size, color, urgency, packaging requirements, etc..."
                      value={rfqForm.description}
                      onChange={handleInputChange}
                      className="w-full bg-primary-black border border-primary-gray rounded p-2.5 text-sm text-white focus:outline-none focus:border-accent-gold resize-none"
                    ></textarea>
                  </div>

                  <div className="flex gap-3 pt-2">
                    <button
                      type="button"
                      onClick={() => setShowQuoteModal(false)}
                      className="flex-1 bg-primary-gray hover:bg-primary-lightgray text-white text-xs font-semibold py-2.5 rounded transition-all"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={submittingRfq}
                      className="flex-1 bg-accent-gold hover:bg-accent-deepgold text-primary-black text-xs font-bold py-2.5 rounded transition-all flex items-center justify-center gap-1 disabled:opacity-50"
                    >
                      {submittingRfq ? (
                        <span className="w-4 h-4 border-2 border-primary-black border-t-transparent rounded-full animate-spin"></span>
                      ) : (
                        <>
                          <Zap className="w-3.5 h-3.5 fill-current" />
                          Submit Bulk Lead Request
                        </>
                      )}
                    </button>
                  </div>
                </form>
              )}
            </motion.div>
          </div>
        )}
      </AnimatePresence>

    </div>
  )
}

export default LandingPage
