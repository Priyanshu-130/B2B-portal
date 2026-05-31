import React, { useState, useEffect } from 'react'
import Sidebar from '../../components/common/Sidebar'
import Navbar from '../../components/common/Navbar'
import api from '../../utils/api'
import { useAuth } from '../../context/AuthContext'
import {
  ClipboardList,
  Plus,
  Zap,
  CheckCircle2,
  AlertCircle,
  Clock,
  DollarSign,
  Briefcase,
  FileText
} from 'lucide-react'

const RetailerRFQs = () => {
  const { user } = useAuth()
  const [rfqs, setRfqs] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  
  // Modal for adding a new RFQ
  const [showRfqModal, setShowRfqModal] = useState(false)
  const [rfqForm, setRfqForm] = useState({
    productName: '',
    category: 'Inverter Batteries',
    quantity: '10',
    unit: 'Units',
    targetPrice: '',
    description: ''
  })
  const [modalError, setModalError] = useState('')
  const [submittingRfq, setSubmittingRfq] = useState(false)

  // Order Conversion state
  const [convertingId, setConvertingId] = useState(null)
  const [conversionSuccess, setConversionSuccess] = useState(false)

  const categories = [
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

  const fetchMyRFQs = async () => {
    try {
      setLoading(true)
      const res = await api.get('/requirements/my-rfqs')
      setRfqs(res.data || [])
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to fetch your RFQs.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchMyRFQs()
  }, [])

  const handleInputChange = (e) => {
    const { name, value } = e.target
    setRfqForm(prev => ({
      ...prev,
      [name]: value
    }))
  }

  // Create new RFQ
  const handleCreateRfq = async (e) => {
    e.preventDefault()
    setModalError('')

    if (!rfqForm.productName.trim()) {
      setModalError('Product Name / Requirement description is required.')
      return
    }

    try {
      setSubmittingRfq(true)
      
      const payload = {
        productName: rfqForm.productName,
        category: rfqForm.category,
        quantity: Number(rfqForm.quantity) || 1,
        unit: rfqForm.unit,
        targetPrice: rfqForm.targetPrice ? Number(rfqForm.targetPrice) : undefined,
        description: rfqForm.description,
        businessName: user.businessName || 'My B2B Shop',
        buyerName: user.name,
        phone: user.phone,
        email: user.email
      }

      const res = await api.post('/requirements/public', payload)
      
      setRfqs(prev => [res.data, ...prev])
      setShowRfqModal(false)
      // Reset
      setRfqForm({
        productName: '',
        category: 'Inverter Batteries',
        quantity: '10',
        unit: 'Units',
        targetPrice: '',
        description: ''
      })
    } catch (err) {
      setModalError(err.response?.data?.message || 'Failed to submit buy requirement.')
    } finally {
      setSubmittingRfq(false)
    }
  }

  // Accept Custom Admin Quote & convert directly into an Order
  const handleAcceptQuote = async (rfqId) => {
    if (!window.confirm('Do you want to accept this custom negotiated price and place a formal B2B order?')) return
    
    try {
      setConvertingId(rfqId)
      const res = await api.post(`/requirements/my-rfqs/${rfqId}/accept`)
      
      // Update local state
      setRfqs(prev => prev.map(item => item._id === rfqId ? { ...item, status: 'Ordered' } : item))
      setConversionSuccess(true)
      setTimeout(() => {
        setConversionSuccess(false)
        window.location.href = '/retailer/orders' // Redirect to track the new order
      }, 1500)
    } catch (err) {
      alert(err.response?.data?.message || 'Failed to accept quote.')
    } finally {
      setConvertingId(null)
    }
  }

  // Helper date formatter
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
        <Sidebar role="retailer" />

        <main className="flex-1 ml-64 p-8 min-h-[calc(100vh-4rem)]">
          <div className="max-w-7xl mx-auto">

            {/* Header */}
            <div className="flex items-center justify-between border-b border-primary-gray/30 pb-6 mb-8">
              <div>
                <h1 className="text-2xl font-bold flex items-center gap-2">
                  <ClipboardList className="w-6 h-6 text-accent-gold" />
                  My Buy Requirements & Quotes
                </h1>
                <p className="text-text-secondary text-sm mt-1">
                  Track your custom procurement leads, view negotiated discounts, and convert accepted quotes into orders.
                </p>
              </div>

              <button
                onClick={() => {
                  setModalError('')
                  setShowRfqModal(true)
                }}
                className="btn-primary flex items-center gap-1.5 text-xs py-2.5"
              >
                <Plus className="w-4 h-4" />
                Post Buy Requirement
              </button>
            </div>

            {/* Content Body */}
            {loading ? (
              <div className="flex items-center justify-center h-64 bg-primary-dark border border-primary-gray/10 rounded-xl">
                <div className="w-8 h-8 border-2 border-accent-gold border-t-transparent rounded-full animate-spin"></div>
              </div>
            ) : error ? (
              <div className="flex items-center gap-2 bg-status-error/10 border border-status-error/20 rounded-xl p-6 text-status-error">
                <AlertCircle className="w-6 h-6 flex-shrink-0" />
                <span>{error}</span>
              </div>
            ) : rfqs.length === 0 ? (
              <div className="text-center py-16 bg-primary-dark/20 border border-primary-gray/10 rounded-xl">
                <ClipboardList className="w-12 h-12 text-text-muted mx-auto mb-3" />
                <h3 className="text-lg font-semibold">No requirements posted yet</h3>
                <p className="text-text-muted text-sm mt-1">
                  Post a buy requirement to receive negotiated distributor bulk quotes from our sales team.
                </p>
              </div>
            ) : (
              <div className="grid md:grid-cols-2 gap-6">
                
                {rfqs.map((rfq) => (
                  <div
                    key={rfq._id}
                    className="bg-primary-dark rounded-xl border border-primary-gray/30 p-5 flex flex-col justify-between card-hover"
                  >
                    <div>
                      {/* Top status header */}
                      <div className="flex justify-between items-start mb-4">
                        <div>
                          <span className="text-[10px] text-accent-gold bg-accent-gold/10 px-2 py-0.5 rounded border border-accent-gold/20 font-bold uppercase">
                            {rfq.category}
                          </span>
                          <h3 className="text-white font-bold text-base mt-2">{rfq.productName}</h3>
                          <p className="text-text-muted text-xs flex items-center gap-1 mt-1">
                            <Clock className="w-3.5 h-3.5" />
                            Submitted: {formatDate(rfq.createdAt)}
                          </p>
                        </div>
                        
                        <span className={`text-[10px] font-extrabold px-2.5 py-1 rounded-full uppercase ${
                          rfq.status === 'Pending' ? 'bg-status-warning/10 text-status-warning' :
                          rfq.status === 'Replied' ? 'bg-status-info/10 text-status-info border border-status-info/30' :
                          rfq.status === 'Ordered' ? 'bg-status-success/10 text-status-success' :
                          'bg-primary-gray text-text-muted'
                        }`}>
                          {rfq.status}
                        </span>
                      </div>

                      {/* Procurement Specs */}
                      <div className="bg-primary-black/40 border border-primary-gray/10 rounded-lg p-3.5 text-xs space-y-2 mb-4">
                        <div className="flex justify-between">
                          <span className="text-text-secondary">Requested Quantity:</span>
                          <span className="text-white font-bold">{rfq.quantity} {rfq.unit}</span>
                        </div>
                        
                        {rfq.targetPrice && (
                          <div className="flex justify-between">
                            <span className="text-text-secondary">Your Target Unit Price:</span>
                            <span className="text-white">Rs. {rfq.targetPrice.toLocaleString()}</span>
                          </div>
                        )}

                        {rfq.description && (
                          <div className="border-t border-primary-gray/15 pt-2 mt-2">
                            <span className="text-text-muted block text-[10px] uppercase font-semibold">Specifications / Notes:</span>
                            <p className="text-text-secondary italic mt-0.5">"{rfq.description}"</p>
                          </div>
                        )}
                      </div>

                      {/* Admin Quoted Custom Offer Response */}
                      {rfq.status === 'Replied' && rfq.adminQuotePrice && (
                        <div className="bg-accent-gold/5 border border-accent-gold/25 rounded-lg p-4 mb-4 space-y-3">
                          <div className="flex justify-between items-center">
                            <span className="text-accent-gold text-xs font-bold uppercase tracking-wider flex items-center gap-1.5">
                              <Zap className="w-4 h-4 fill-accent-gold" />
                              Custom Distributor Quote Received!
                            </span>
                            <span className="text-white text-base font-extrabold">
                              Rs. {rfq.adminQuotePrice.toLocaleString()} <span className="text-[10px] text-text-secondary font-normal">/ {rfq.unit.slice(0,-1)}</span>
                            </span>
                          </div>
                          
                          {rfq.adminNote && (
                            <div className="border-t border-accent-gold/15 pt-2 text-xs">
                              <span className="text-text-secondary font-semibold block">Sales Note:</span>
                              <p className="text-white/90 italic mt-0.5">"{rfq.adminNote}"</p>
                            </div>
                          )}
                        </div>
                      )}

                      {/* Completed order details */}
                      {rfq.status === 'Ordered' && (
                        <div className="bg-status-success/5 border border-status-success/20 rounded-lg p-3 text-xs mb-4 flex items-center gap-2 text-status-success font-medium">
                          <CheckCircle2 className="w-4 h-4" />
                          <span>Custom quote accepted! Formal B2B order has been generated.</span>
                        </div>
                      )}
                    </div>

                    {/* Footer Accept Checkout Trigger */}
                    {rfq.status === 'Replied' && (
                      <button
                        onClick={() => handleAcceptQuote(rfq._id)}
                        disabled={convertingId !== null}
                        className="w-full bg-accent-gold hover:bg-accent-deepgold disabled:opacity-50 text-primary-black text-xs font-bold py-2.5 rounded-lg transition-all flex items-center justify-center gap-1.5"
                      >
                        {convertingId === rfq._id ? (
                          <span className="w-4 h-4 border-2 border-primary-black border-t-transparent rounded-full animate-spin"></span>
                        ) : (
                          <>
                            <CheckCircle2 className="w-4 h-4" />
                            Accept Quote & Place Order
                          </>
                        )}
                      </button>
                    )}

                  </div>
                ))}

              </div>
            )}

          </div>
        </main>
      </div>

      {/* Post Buy Requirement Modal Dialog */}
      {showRfqModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center px-4">
          <div
            onClick={() => setShowRfqModal(false)}
            className="absolute inset-0 bg-black/60 backdrop-blur-sm"
          ></div>

          <div className="bg-primary-dark border border-primary-gray/50 rounded-2xl w-full max-w-lg p-6 relative z-10 shadow-glow-lg overflow-y-auto max-h-[90vh]">
            <div className="flex justify-between items-center border-b border-primary-gray/25 pb-4 mb-5">
              <h3 className="text-lg font-bold text-white flex items-center gap-2">
                <ClipboardList className="w-5 h-5 text-accent-gold" />
                Post Wholesale Buy Requirement
              </h3>
              <button
                onClick={() => setShowRfqModal(false)}
                className="text-text-muted hover:text-white"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleCreateRfq} className="space-y-4">
              {modalError && (
                <div className="flex items-center gap-2 bg-status-error/10 border border-status-error/20 rounded-lg p-3 text-status-error text-xs">
                  <AlertCircle className="w-4 h-4 flex-shrink-0" />
                  <span>{modalError}</span>
                </div>
              )}

              <div>
                <label className="text-[10px] text-text-secondary uppercase block mb-1">Product Details / Requirement Description *</label>
                <input
                  type="text"
                  name="productName"
                  value={rfqForm.productName}
                  onChange={handleInputChange}
                  placeholder="e.g. V-Guard Ceiling Fan 1200mm decorative"
                  className="w-full bg-primary-black border border-primary-gray rounded p-2.5 text-sm text-white focus:outline-none focus:border-accent-gold"
                  required
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="text-[10px] text-text-secondary uppercase block mb-1">Category</label>
                  <select
                    name="category"
                    value={rfqForm.category}
                    onChange={handleInputChange}
                    className="w-full bg-primary-black border border-primary-gray rounded p-2.5 text-sm text-white focus:outline-none focus:border-accent-gold"
                  >
                    {categories.map(cat => (
                      <option key={cat} value={cat}>{cat}</option>
                    ))}
                  </select>
                </div>
                
                <div>
                  <label className="text-[10px] text-text-secondary uppercase block mb-1">Target Price (Optional, INR/Unit)</label>
                  <input
                    type="number"
                    name="targetPrice"
                    value={rfqForm.targetPrice}
                    onChange={handleInputChange}
                    placeholder="e.g. 2500"
                    className="w-full bg-primary-black border border-primary-gray rounded p-2.5 text-sm text-white focus:outline-none focus:border-accent-gold"
                  />
                </div>
              </div>

              <div>
                <label className="text-[10px] text-text-secondary uppercase block mb-1">Estimated Quantity *</label>
                <div className="flex">
                  <input
                    type="number"
                    name="quantity"
                    min="1"
                    value={rfqForm.quantity}
                    onChange={handleInputChange}
                    className="w-2/3 bg-primary-black border border-primary-gray border-r-0 rounded-l p-2.5 text-sm text-white focus:outline-none focus:border-accent-gold"
                    required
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
                <label className="text-[10px] text-text-secondary uppercase block mb-1">Additional Specifications</label>
                <textarea
                  name="description"
                  rows="3"
                  value={rfqForm.description}
                  onChange={handleInputChange}
                  placeholder="Provide sizes, wire thicknesses, color choices, transport packaging details, delivery deadline..."
                  className="w-full bg-primary-black border border-primary-gray rounded p-2.5 text-sm text-white focus:outline-none focus:border-accent-gold resize-none"
                ></textarea>
              </div>

              <div className="flex gap-3 pt-3 border-t border-primary-gray/25">
                <button
                  type="button"
                  onClick={() => setShowRfqModal(false)}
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
                      Submit Buy Lead
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Success checkout banner popup */}
      {conversionSuccess && (
        <div className="fixed bottom-5 right-5 z-50 animate-bounce">
          <div className="bg-status-success text-white px-6 py-4 rounded-xl shadow-glow-lg flex items-center gap-3 border border-white/20">
            <CheckCircle2 className="w-6 h-6 animate-pulse" />
            <div>
              <p className="font-bold text-sm">Custom Quote Accepted!</p>
              <p className="text-xs text-white/95">Order generated. Redirecting to billing...</p>
            </div>
          </div>
        </div>
      )}

    </div>
  )
}

export default RetailerRFQs
