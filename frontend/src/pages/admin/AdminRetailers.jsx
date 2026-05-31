import React, { useState, useEffect } from 'react'
import { motion } from 'framer-motion'
import {
  Users,
  Search,
  Phone,
  MapPin,
  ShoppingCart,
  TrendingUp,
  Mail,
  User
} from 'lucide-react'
import Sidebar from '../../components/common/Sidebar'
import { SkeletonTable } from '../../components/common/LoadingSkeleton'

const AdminRetailers = () => {
  const [loading, setLoading] = useState(true)
  const [retailers, setRetailers] = useState([])
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedRetailer, setSelectedRetailer] = useState(null)

  useEffect(() => {
    setTimeout(() => {
      setRetailers([
        { id: 1, name: 'Sharma Electronics', contact: 'Rajesh Sharma', email: 'rajesh@sharmaelectronics.com', phone: '+91 98765 43210', address: '123 Main Road, Delhi', orders: 48, totalSpent: 1850000, status: 'active', joinDate: '2023-03-15' },
        { id: 2, name: 'Patel Hardware', contact: 'Amit Patel', email: 'amit@patelhardware.com', phone: '+91 98765 43211', address: '456 Market Street, Mumbai', orders: 38, totalSpent: 1280000, status: 'active', joinDate: '2023-04-22' },
        { id: 3, name: 'Kumar Electricals', contact: 'Vikram Kumar', email: 'vikram@kumarelectricals.com', phone: '+91 98765 43212', address: '789 Industrial Area, Bangalore', orders: 42, totalSpent: 1520000, status: 'active', joinDate: '2023-02-10' },
        { id: 4, name: 'Singh Traders', contact: 'Gurpreet Singh', email: 'gurpreet@singhtraders.com', phone: '+91 98765 43213', address: '321 Commerce Lane, Chennai', orders: 28, totalSpent: 930000, status: 'active', joinDate: '2023-05-18' },
        { id: 5, name: 'Gupta Enterprises', contact: 'Sanjay Gupta', email: 'sanjay@guptaenterprises.com', phone: '+91 98765 43214', address: '654 Business Park, Pune', orders: 35, totalSpent: 1150000, status: 'active', joinDate: '2023-01-05' },
        { id: 6, name: 'Reddy Stores', contact: 'Ramesh Reddy', email: 'ramesh@reddystores.com', phone: '+91 98765 43215', address: '987 Retail Hub, Hyderabad', orders: 22, totalSpent: 680000, status: 'inactive', joinDate: '2023-06-30' },
        { id: 7, name: 'Mehta Suppliers', contact: 'Priya Mehta', email: 'priya@mehtasuppliers.com', phone: '+91 98765 43216', address: '147 Wholesale Market, Ahmedabad', orders: 31, totalSpent: 1120000, status: 'active', joinDate: '2023-03-28' },
        { id: 8, name: 'Joshi Electronics', contact: 'Nitin Joshi', email: 'nitin@joshielectronics.com', phone: '+91 98765 43217', address: '258 Electronics Zone, Jaipur', orders: 19, totalSpent: 540000, status: 'active', joinDate: '2023-07-12' },
        { id: 9, name: 'Agarwal Hardware', contact: 'Suresh Agarwal', email: 'suresh@agarwalhardware.com', phone: '+91 98765 43218', address: '369 Hardware Street, Kolkata', orders: 45, totalSpent: 1680000, status: 'active', joinDate: '2023-02-25' },
        { id: 10, name: 'Verma Traders', contact: 'Anil Verma', email: 'anil@vermatraders.com', phone: '+91 98765 43219', address: '741 Trade Center, Lucknow', orders: 15, totalSpent: 420000, status: 'inactive', joinDate: '2023-08-05' },
      ])
      setLoading(false)
    }, 1000)
  }, [])

  const filteredRetailers = retailers.filter(r =>
    r.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
    r.contact.toLowerCase().includes(searchQuery.toLowerCase()) ||
    r.email.toLowerCase().includes(searchQuery.toLowerCase())
  )

  const activeCount = retailers.filter(r => r.status === 'active').length
  const totalRevenue = retailers.reduce((sum, r) => sum + r.totalSpent, 0)

  return (
    <div className="min-h-screen bg-primary-black">
      <Sidebar role="admin" />
      <div className="ml-64 pt-16">
        <div className="p-6 max-w-7xl mx-auto">
          <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }} className="mb-8">
            <h1 className="text-2xl font-bold text-white">Retailer Management</h1>
            <p className="text-text-secondary mt-1">Manage your retailer network</p>
          </motion.div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-8">
            <div className="card">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-text-muted text-sm">Total Retailers</p>
                  <p className="text-2xl font-bold text-white">{retailers.length}</p>
                </div>
                <div className="w-12 h-12 bg-accent-gold/10 rounded-lg flex items-center justify-center">
                  <Users className="w-6 h-6 text-accent-gold" />
                </div>
              </div>
            </div>
            <div className="card">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-text-muted text-sm">Active Retailers</p>
                  <p className="text-2xl font-bold text-status-success">{activeCount}</p>
                </div>
                <div className="w-12 h-12 bg-status-success/10 rounded-lg flex items-center justify-center">
                  <TrendingUp className="w-6 h-6 text-status-success" />
                </div>
              </div>
            </div>
            <div className="card">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-text-muted text-sm">Total Revenue</p>
                  <p className="text-2xl font-bold text-white">₹{(totalRevenue / 100000).toFixed(1)}L</p>
                </div>
                <div className="w-12 h-12 bg-status-info/10 rounded-lg flex items-center justify-center">
                  <ShoppingCart className="w-6 h-6 text-status-info" />
                </div>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap gap-4 mb-6">
            <div className="flex-1 min-w-[300px] relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-text-muted" />
              <input type="text" placeholder="Search retailers..." value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} className="input-field pl-10" />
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
                      <th className="table-header">Retailer</th>
                      <th className="table-header">Contact</th>
                      <th className="table-header">Orders</th>
                      <th className="table-header">Total Spent</th>
                      <th className="table-header">Status</th>
                      <th className="table-header">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredRetailers.map((retailer) => (
                      <tr key={retailer.id} className="table-row">
                        <td className="table-cell">
                          <div className="flex items-center gap-3">
                            <div className="w-10 h-10 bg-accent-gold/10 rounded-full flex items-center justify-center flex-shrink-0">
                              <User className="w-5 h-5 text-accent-gold" />
                            </div>
                            <div>
                              <p className="text-white text-sm font-medium">{retailer.name}</p>
                              <p className="text-text-muted text-xs">{retailer.email}</p>
                            </div>
                          </div>
                        </td>
                        <td className="table-cell">
                          <div className="text-sm">
                            <p className="text-white">{retailer.contact}</p>
                            <p className="text-text-muted text-xs">{retailer.phone}</p>
                          </div>
                        </td>
                        <td className="table-cell text-sm">{retailer.orders}</td>
                        <td className="table-cell text-sm font-medium">₹{(retailer.totalSpent / 100000).toFixed(1)}L</td>
                        <td className="table-cell">
                          <span className={`badge ${retailer.status === 'active' ? 'badge-instock' : 'badge-pending'}`}>
                            {retailer.status.charAt(0).toUpperCase() + retailer.status.slice(1)}
                          </span>
                        </td>
                        <td className="table-cell">
                          <button onClick={() => setSelectedRetailer(retailer)} className="text-accent-gold text-sm hover:text-accent-deepgold font-medium">
                            View Details
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {filteredRetailers.length === 0 && (
                <div className="text-center py-12">
                  <Users className="w-12 h-12 text-text-muted mx-auto mb-3" />
                  <p className="text-text-secondary">No retailers found</p>
                </div>
              )}
            </div>
          )}

          {selectedRetailer && (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-center justify-center p-4" onClick={() => setSelectedRetailer(null)}>
              <motion.div initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="bg-primary-dark border border-primary-gray rounded-xl max-w-lg w-full" onClick={(e) => e.stopPropagation()}>
                <div className="p-6 border-b border-primary-gray/30">
                  <div className="flex items-center gap-4">
                    <div className="w-16 h-16 bg-accent-gold/10 rounded-full flex items-center justify-center">
                      <User className="w-8 h-8 text-accent-gold" />
                    </div>
                    <div>
                      <h2 className="text-xl font-bold text-white">{selectedRetailer.name}</h2>
                      <p className="text-text-muted">{selectedRetailer.contact}</p>
                    </div>
                  </div>
                </div>
                <div className="p-6 space-y-4">
                  <div className="grid grid-cols-2 gap-4">
                    <div className="card">
                      <p className="text-text-muted text-xs">Total Orders</p>
                      <p className="text-2xl font-bold text-white">{selectedRetailer.orders}</p>
                    </div>
                    <div className="card">
                      <p className="text-text-muted text-xs">Total Spent</p>
                      <p className="text-2xl font-bold text-accent-gold">₹{(selectedRetailer.totalSpent / 100000).toFixed(1)}L</p>
                    </div>
                  </div>
                  <div className="space-y-3">
                    <div className="flex items-center gap-3">
                      <Mail className="w-4 h-4 text-accent-gold" />
                      <span className="text-white text-sm">{selectedRetailer.email}</span>
                    </div>
                    <div className="flex items-center gap-3">
                      <Phone className="w-4 h-4 text-accent-gold" />
                      <span className="text-white text-sm">{selectedRetailer.phone}</span>
                    </div>
                    <div className="flex items-center gap-3">
                      <MapPin className="w-4 h-4 text-accent-gold" />
                      <span className="text-white text-sm">{selectedRetailer.address}</span>
                    </div>
                  </div>
                  <div className="border-t border-primary-gray/30 pt-4">
                    <p className="text-text-muted text-xs">Member since {selectedRetailer.joinDate}</p>
                  </div>
                </div>
              </motion.div>
            </motion.div>
          )}
        </div>
      </div>
    </div>
  )
}

export default AdminRetailers
