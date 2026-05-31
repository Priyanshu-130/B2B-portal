import React, { useState, useEffect } from 'react'
import Sidebar from '../../components/common/Sidebar'
import Navbar from '../../components/common/Navbar'
import api from '../../utils/api'
import {
  ClipboardList,
  Phone,
  MessageSquare,
  Zap,
  Filter,
  Check,
  Search,
  AlertCircle,
  TrendingUp,
  User,
  Calendar,
  DollarSign,
  Clock
} from 'lucide-react'

const AdminRFQs = () => {
  const [rfqs, setRfqs] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  
  // Filtering & Search
  const [statusFilter, setStatusFilter] = useState('all')
  const [searchQuery, setSearchQuery] = useState('')
  
  // Drawer / Response Modal State
  const [selectedRfq, setSelectedRfq] = useState(null)
  const [quotePrice, setQuotePrice] = useState('')
  const [adminNote, setAdminNote] = useState('')
  const [submittingQuote, setSubmittingQuote] = useState(false)
  const [quoteSuccess, setQuoteSuccess] = useState(false)

  const fetchRFQs = async () => {
    try {
      setLoading(true)
      const res = await api.get('/requirements/admin/all')
      setRfqs(res.data || [])
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to fetch B2B RFQs / leads.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchRFQs()
  }, [])

  // Auto-fill price suggestion when selecting a product
  const handleOpenQuoteDrawer = (rfq) => {
    setSelectedRfq(rfq)
    setQuotePrice(rfq.adminQuotePrice || rfq.targetPrice || rfq.product?.price || '')
    setAdminNote(rfq.adminNote || 'We can dispatch this directly from our Zeromile warehouse via tomorrow morning transport route. Let us know if you want to proceed.')
    setQuoteSuccess(false)
  }

  // Handle Quote Submit
  const handleSendQuote = async (e) => {
    e.preventDefault()
    if (!quotePrice || Number(quotePrice) <= 0) {
      alert('Please enter a valid wholesale unit price.')
      return
    }

    try {
      setSubmittingQuote(true)
      const res = await api.put(`/requirements/admin/${selectedRfq._id}/quote`, {
        adminQuotePrice: Number(quotePrice),
        adminNote
      })
      
      // Update list locally
      setRfqs(prev => prev.map(item => item._id === selectedRfq._id ? { ...item, ...res.data } : item))
      setQuoteSuccess(true)
      setTimeout(() => {
        setSelectedRfq(null)
      }, 1500)
    } catch (err) {
      alert(err.response?.data?.message || 'Failed to submit B2B wholesale quote.')
    } finally {
      setSubmittingQuote(false)
    }
  }

  // Filtered RFQs list
  const filteredRfqs = rfqs.filter(rfq => {
    const matchesStatus = statusFilter === 'all' || rfq.status.toLowerCase() === statusFilter.toLowerCase()
    const matchesSearch = 
      rfq.productName.toLowerCase().includes(searchQuery.toLowerCase()) ||
      rfq.businessName.toLowerCase().includes(searchQuery.toLowerCase()) ||
      rfq.buyerName.toLowerCase().includes(searchQuery.toLowerCase())
    return matchesStatus && matchesSearch
  })

  // Format Date helper
  const formatDate = (dateStr) => {
    return new Date(dateStr).toLocaleDateString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric'
    })
  }

  return (
    <div className="min-h-screen bg-primary-black text-white">
      <Navbar />
      
      <div className="flex pt-16">
        <Sidebar role="admin" />
        
        <main className="flex-1 ml-64 p-8 min-h-[calc(100vh-4rem)]">
          <div className="max-w-7xl mx-auto">
            
            {/* Header */}
            <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 mb-8">
              <div>
                <h1 className="text-2xl font-bold flex items-center gap-2">
                  <ClipboardList className="w-6 h-6 text-accent-gold" />
                  B2B Buy Leads & RFQs Board
                </h1>
                <p className="text-text-secondary text-sm mt-1">
                  Manage bulk wholesale procurement inquiries from Shri Hari guest buyers and partner retailers.
                </p>
              </div>

              {/* Stats overview cards */}
              <div className="flex gap-4">
                <div className="bg-primary-dark rounded-xl border border-primary-gray/30 px-5 py-3 text-center">
                  <p className="text-text-muted text-[10px] uppercase font-bold tracking-wider">Total Leads</p>
                  <p className="text-white text-lg font-extrabold mt-1">{rfqs.length}</p>
                </div>
                <div className="bg-primary-dark rounded-xl border border-primary-gray/30 px-5 py-3 text-center">
                  <p className="text-text-muted text-[10px] uppercase font-bold tracking-wider">Pending Quotes</p>
                  <p className="text-accent-gold text-lg font-extrabold mt-1">
                    {rfqs.filter(r => r.status === 'Pending').length}
                  </p>
                </div>
                <div className="bg-primary-dark rounded-xl border border-primary-gray/30 px-5 py-3 text-center">
                  <p className="text-text-muted text-[10px] uppercase font-bold tracking-wider">Converted Orders</p>
                  <p className="text-status-success text-lg font-extrabold mt-1">
                    {rfqs.filter(r => r.status === 'Ordered').length}
                  </p>
                </div>
              </div>
            </div>

            {/* Filter and Search Bar */}
            <div className="bg-primary-dark rounded-xl border border-primary-gray/30 p-4 mb-6 flex flex-col md:flex-row gap-4 justify-between items-center">
              
              {/* Status Filters */}
              <div className="flex gap-2 w-full md:w-auto overflow-x-auto">
                {['All', 'Pending', 'Replied', 'Ordered'].map((status) => (
                  <button
                    key={status}
                    onClick={() => setStatusFilter(status.toLowerCase())}
                    className={`text-xs px-4 py-2 rounded-lg font-semibold border transition-all ${
                      statusFilter === status.toLowerCase()
                        ? 'bg-accent-gold border-accent-gold text-primary-black'
                        : 'border-primary-gray text-text-secondary hover:border-white'
                    }`}
                  >
                    {status}
                  </button>
                ))}
              </div>

              {/* Search */}
              <div className="w-full md:w-80 relative">
                <Search className="w-4 h-4 text-text-muted absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Search buyer, shop, or product..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full bg-primary-black border border-primary-gray/70 rounded-lg pl-9 pr-4 py-2 text-xs text-white placeholder-text-muted focus:outline-none focus:border-accent-gold"
                />
              </div>
            </div>

            {/* Main Leads Board */}
            {loading ? (
              <div className="flex items-center justify-center h-64 bg-primary-dark border border-primary-gray/10 rounded-xl">
                <div className="w-8 h-8 border-2 border-accent-gold border-t-transparent rounded-full animate-spin"></div>
              </div>
            ) : error ? (
              <div className="flex items-center gap-2 bg-status-error/10 border border-status-error/20 rounded-xl p-6 text-status-error">
                <AlertCircle className="w-6 h-6 flex-shrink-0" />
                <span>{error}</span>
              </div>
            ) : filteredRfqs.length === 0 ? (
              <div className="text-center py-16 bg-primary-dark/20 border border-primary-gray/10 rounded-xl">
                <ClipboardList className="w-12 h-12 text-text-muted mx-auto mb-3" />
                <h3 className="text-lg font-semibold">No B2B leads found</h3>
                <p className="text-text-muted text-sm mt-1">There are no procurement requests matching the current filters.</p>
              </div>
            ) : (
              <div className="bg-primary-dark rounded-xl border border-primary-gray/30 overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-primary-gray/30 bg-primary-black/30 text-xs text-text-muted font-semibold uppercase tracking-wider">
                        <th className="py-4 px-6">Buyer Details</th>
                        <th className="py-4 px-6">Product Requirement</th>
                        <th className="py-4 px-6 text-center">Qty / Unit</th>
                        <th className="py-4 px-6">Target vs Quote</th>
                        <th className="py-4 px-6">Date</th>
                        <th className="py-4 px-6 text-center">Status</th>
                        <th className="py-4 px-6 text-center">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-primary-gray/20 text-sm">
                      {filteredRfqs.map((rfq) => (
                        <tr key={rfq._id} className="hover:bg-primary-black/20 transition-colors">
                          
                          {/* Buyer info */}
                          <td className="py-4 px-6">
                            <div>
                              <p className="text-white font-bold">{rfq.businessName}</p>
                              <p className="text-text-secondary text-xs mt-0.5 flex items-center gap-1">
                                <User className="w-3 h-3 text-accent-gold" />
                                {rfq.buyerName}
                              </p>
                              <p className="text-text-muted text-xs flex items-center gap-1 mt-0.5">
                                <Phone className="w-3 h-3" />
                                {rfq.phone}
                              </p>
                            </div>
                          </td>

                          {/* Product Info */}
                          <td className="py-4 px-6">
                            <div>
                              <p className="text-white font-semibold">{rfq.productName}</p>
                              <span className="text-[10px] text-accent-gold bg-accent-gold/5 px-2 py-0.5 rounded border border-accent-gold/10 inline-block mt-1">
                                {rfq.category}
                              </span>
                            </div>
                          </td>

                          {/* Quantity */}
                          <td className="py-4 px-6 text-center text-white font-bold">
                            {rfq.quantity} <span className="text-xs text-text-secondary font-normal">{rfq.unit}</span>
                          </td>

                          {/* Price breaks */}
                          <td className="py-4 px-6">
                            <div className="space-y-0.5 text-xs">
                              {rfq.targetPrice ? (
                                <p className="text-text-muted">Target: <span className="text-white font-medium">Rs. {rfq.targetPrice}</span></p>
                              ) : (
                                <p className="text-text-muted">Target: <span className="italic">Not set</span></p>
                              )}
                              
                              {rfq.adminQuotePrice ? (
                                <p className="text-accent-gold font-bold">Quote: Rs. {rfq.adminQuotePrice}</p>
                              ) : rfq.product?.price ? (
                                <p className="text-text-secondary">Catalog: Rs. {rfq.product.price}</p>
                              ) : (
                                <p className="text-text-muted">Quote: <span className="italic">Pending</span></p>
                              )}
                            </div>
                          </td>

                          {/* Date */}
                          <td className="py-4 px-6 text-xs text-text-secondary">
                            {formatDate(rfq.createdAt)}
                          </td>

                          {/* Status */}
                          <td className="py-4 px-6 text-center">
                            <span className={`text-[10px] font-bold px-2.5 py-1 rounded-full uppercase ${
                              rfq.status === 'Pending' ? 'bg-status-warning/10 text-status-warning' :
                              rfq.status === 'Replied' ? 'bg-status-info/10 text-status-info' :
                              rfq.status === 'Ordered' ? 'bg-status-success/10 text-status-success' :
                              'bg-primary-gray text-text-muted'
                            }`}>
                              {rfq.status}
                            </span>
                          </td>

                          {/* Quick Actions */}
                          <td className="py-4 px-6 text-center">
                            <div className="flex items-center justify-center gap-2">
                              {/* WhatsApp Direct Action */}
                              <a
                                href={`https://wa.me/91${rfq.phone.replace(/[^0-9]/g, '')}?text=Hi%20${rfq.buyerName},%20we%20received%20your%20wholesale%20requirement%20for%20${rfq.productName}%20on%20Shri%20Hari%20Agency...`}
                                target="_blank"
                                rel="noreferrer"
                                className="w-8 h-8 rounded-lg bg-status-success/10 text-status-success hover:bg-status-success/20 transition-all flex items-center justify-center"
                                title="WhatsApp Buyer"
                              >
                                <MessageSquare className="w-4 h-4" />
                              </a>
                              
                              {/* Quoting trigger */}
                              {rfq.status !== 'Ordered' && rfq.status !== 'Closed' ? (
                                <button
                                  onClick={() => handleOpenQuoteDrawer(rfq)}
                                  className="px-3 py-1.5 rounded bg-accent-gold hover:bg-accent-deepgold text-primary-black text-xs font-bold transition-all flex items-center gap-1"
                                >
                                  <Zap className="w-3.5 h-3.5 fill-current" />
                                  Quote
                                </button>
                              ) : (
                                <span className="text-xs text-text-muted">-</span>
                              )}
                            </div>
                          </td>

                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

          </div>
        </main>
      </div>

      {/* Quote / negotiation Side Panel Drawer */}
      <AnimatePresence>
        {selectedRfq && (
          <div className="fixed inset-0 z-50 flex justify-end">
            
            {/* Backdrop */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 0.5 }}
              exit={{ opacity: 0 }}
              onClick={() => setSelectedRfq(null)}
              className="absolute inset-0 bg-black"
            ></motion.div>

            {/* Slideout Panel */}
            <motion.div
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ type: 'spring', damping: 25, stiffness: 200 }}
              className="w-full max-w-md bg-primary-dark border-l border-primary-gray/40 min-h-screen relative z-10 p-6 flex flex-col justify-between"
            >
              <div>
                
                {/* Header */}
                <div className="flex justify-between items-center border-b border-primary-gray/20 pb-4 mb-6">
                  <h3 className="text-lg font-bold flex items-center gap-2">
                    <Zap className="w-5 h-5 text-accent-gold" />
                    Submit Custom Wholesale Quote
                  </h3>
                  <button
                    onClick={() => setSelectedRfq(null)}
                    className="text-text-muted hover:text-white"
                  >
                    ✕
                  </button>
                </div>

                {quoteSuccess ? (
                  <div className="text-center py-12">
                    <div className="w-16 h-16 bg-status-success/10 border border-status-success/20 rounded-full flex items-center justify-center mx-auto mb-4 animate-bounce">
                      <Check className="w-8 h-8 text-status-success" />
                    </div>
                    <h4 className="text-lg font-bold text-white mb-2">Quote Sent Successfully!</h4>
                    <p className="text-text-secondary text-sm">
                      The wholesale price is updated. Logged-in retailers can immediately checkout this quote.
                    </p>
                  </div>
                ) : (
                  <form onSubmit={handleSendQuote} className="space-y-5">
                    
                    {/* Buyer Information Summary */}
                    <div className="bg-primary-black/50 border border-primary-gray/10 rounded-xl p-4 space-y-2">
                      <p className="text-[10px] text-accent-gold uppercase font-bold tracking-wider">Buyer Card</p>
                      <div>
                        <h4 className="text-white font-bold">{selectedRfq.businessName}</h4>
                        <p className="text-text-secondary text-xs">{selectedRfq.buyerName} ({selectedRfq.phone})</p>
                        {selectedRfq.email && <p className="text-text-muted text-[10px]">{selectedRfq.email}</p>}
                      </div>
                      <div className="border-t border-primary-gray/10 pt-2 text-xs space-y-1">
                        <p className="text-text-secondary">
                          Requested item: <span className="text-white font-bold">{selectedRfq.productName}</span>
                        </p>
                        <p className="text-text-secondary">
                          Quantity: <span className="text-white font-extrabold">{selectedRfq.quantity} {selectedRfq.unit}</span>
                        </p>
                        {selectedRfq.description && (
                          <p className="text-text-muted italic mt-1 bg-primary-black/30 p-2 rounded">
                            "{selectedRfq.description}"
                          </p>
                        )}
                      </div>
                    </div>

                    {/* Dynamic Guide Info */}
                    {selectedRfq.product && (
                      <div className="bg-primary-black/20 rounded-lg p-3 border border-primary-gray/10 text-xs text-text-secondary space-y-1">
                        <p className="flex justify-between">
                          <span>Catalog Standard Price:</span>
                          <span className="text-white">Rs. {selectedRfq.product.price.toLocaleString()}</span>
                        </p>
                        <p className="flex justify-between text-status-success font-medium">
                          <span>Volume suggestion (10+):</span>
                          <span>Rs. {Math.round(selectedRfq.product.price * 0.95).toLocaleString()}</span>
                        </p>
                        <p className="flex justify-between text-accent-gold font-bold">
                          <span>Bulk suggestion (50+):</span>
                          <span>Rs. {Math.round(selectedRfq.product.price * 0.9).toLocaleString()}</span>
                        </p>
                        <p className="flex justify-between border-t border-primary-gray/10 pt-1">
                          <span>Current stock level:</span>
                          <span className={selectedRfq.product.stock <= selectedRfq.product.threshold ? 'text-status-error font-bold' : 'text-status-success font-medium'}>
                            {selectedRfq.product.stock} units
                          </span>
                        </p>
                      </div>
                    )}

                    {/* Price Quote Form */}
                    <div className="space-y-4">
                      <div>
                        <label className="text-xs text-text-secondary block mb-1">Negociated Price per Unit (INR) *</label>
                        <div className="relative">
                          <DollarSign className="w-4 h-4 text-text-muted absolute left-3 top-1/2 -translate-y-1/2" />
                          <input
                            type="number"
                            placeholder="e.g. 13500"
                            value={quotePrice}
                            onChange={(e) => setQuotePrice(e.target.value)}
                            className="w-full bg-primary-black border border-primary-gray rounded-lg pl-9 pr-4 py-2.5 text-sm text-white focus:outline-none focus:border-accent-gold"
                            required
                          />
                        </div>
                      </div>

                      <div>
                        <label className="text-xs text-text-secondary block mb-1">Message to Buyer</label>
                        <textarea
                          rows="4"
                          placeholder="Provide details about availability, delivery options, transit timelines, warranties, or payment terms..."
                          value={adminNote}
                          onChange={(e) => setAdminNote(e.target.value)}
                          className="w-full bg-primary-black border border-primary-gray rounded-lg p-3 text-sm text-white focus:outline-none focus:border-accent-gold resize-none"
                        ></textarea>
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={submittingQuote}
                      className="w-full bg-accent-gold hover:bg-accent-deepgold text-primary-black text-sm font-bold py-3 rounded-lg transition-all flex items-center justify-center gap-1.5 disabled:opacity-50"
                    >
                      {submittingQuote ? (
                        <span className="w-4 h-4 border-2 border-primary-black border-t-transparent rounded-full animate-spin"></span>
                      ) : (
                        <>
                          <Zap className="w-4 h-4 fill-current" />
                          Send negotiated B2B Quote
                        </>
                      )}
                    </button>
                  </form>
                )}

              </div>

              <div className="border-t border-primary-gray/20 pt-4 flex gap-3">
                <button
                  onClick={() => setSelectedRfq(null)}
                  className="w-full bg-primary-gray hover:bg-primary-lightgray text-white text-xs font-semibold py-2.5 rounded-lg transition-all"
                >
                  Close panel
                </button>
              </div>

            </motion.div>
          </div>
        )}
      </AnimatePresence>

    </div>
  )
}

export default AdminRFQs
