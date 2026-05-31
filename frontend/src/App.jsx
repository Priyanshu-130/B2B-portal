import React from 'react'
import { Routes, Route, Navigate } from 'react-router-dom'
import { useAuth } from './context/AuthContext'

// Public Pages
import LandingPage from './pages/public/LandingPage'
import LoginPage from './pages/public/LoginPage'
import SignupPage from './pages/public/SignupPage'

// Retailer Pages
import RetailerDashboard from './pages/retailer/RetailerDashboard'
import RetailerProducts from './pages/retailer/RetailerProducts'
import CartPage from './pages/retailer/CartPage'
import RetailerOrders from './pages/retailer/RetailerOrders'
import RetailerRFQs from './pages/retailer/RetailerRFQs'

// Admin Pages
import AdminDashboard from './pages/admin/AdminDashboard'
import AdminProducts from './pages/admin/AdminProducts'
import AdminInventory from './pages/admin/AdminInventory'
import AdminOrders from './pages/admin/AdminOrders'
import AdminRetailers from './pages/admin/AdminRetailers'
import AdminAnalytics from './pages/admin/AdminAnalytics'
import AdminRFQs from './pages/admin/AdminRFQs'

const ProtectedRoute = ({ children, allowedRole }) => {
  const { user, loading } = useAuth()

  if (loading) {
    return (
      <div className="min-h-screen bg-primary-black flex items-center justify-center">
        <div className="w-8 h-8 border-2 border-accent-gold border-t-transparent rounded-full animate-spin"></div>
      </div>
    )
  }

  if (!user) {
    return <Navigate to="/login" replace />
  }

  if (allowedRole && user.role !== allowedRole) {
    return <Navigate to={user.role === 'admin' ? '/admin/dashboard' : '/retailer/dashboard'} replace />
  }

  return children
}

const PublicRoute = ({ children }) => {
  const { user } = useAuth()
  if (user) {
    return <Navigate to={user.role === 'admin' ? '/admin/dashboard' : '/retailer/dashboard'} replace />
  }
  return children
}

function App() {
  return (
    <Routes>
      {/* Public Routes */}
      <Route path="/" element={<LandingPage />} />
      <Route path="/login" element={<PublicRoute><LoginPage /></PublicRoute>} />
      <Route path="/signup" element={<PublicRoute><SignupPage /></PublicRoute>} />

      {/* Retailer Routes */}
      <Route path="/retailer/dashboard" element={<ProtectedRoute allowedRole="retailer"><RetailerDashboard /></ProtectedRoute>} />
      <Route path="/retailer/products" element={<ProtectedRoute allowedRole="retailer"><RetailerProducts /></ProtectedRoute>} />
      <Route path="/retailer/cart" element={<ProtectedRoute allowedRole="retailer"><CartPage /></ProtectedRoute>} />
      <Route path="/retailer/orders" element={<ProtectedRoute allowedRole="retailer"><RetailerOrders /></ProtectedRoute>} />
      <Route path="/retailer/rfqs" element={<ProtectedRoute allowedRole="retailer"><RetailerRFQs /></ProtectedRoute>} />

      {/* Admin Routes */}
      <Route path="/admin/dashboard" element={<ProtectedRoute allowedRole="admin"><AdminDashboard /></ProtectedRoute>} />
      <Route path="/admin/products" element={<ProtectedRoute allowedRole="admin"><AdminProducts /></ProtectedRoute>} />
      <Route path="/admin/inventory" element={<ProtectedRoute allowedRole="admin"><AdminInventory /></ProtectedRoute>} />
      <Route path="/admin/orders" element={<ProtectedRoute allowedRole="admin"><AdminOrders /></ProtectedRoute>} />
      <Route path="/admin/retailers" element={<ProtectedRoute allowedRole="admin"><AdminRetailers /></ProtectedRoute>} />
      <Route path="/admin/analytics" element={<ProtectedRoute allowedRole="admin"><AdminAnalytics /></ProtectedRoute>} />
      <Route path="/admin/rfqs" element={<ProtectedRoute allowedRole="admin"><AdminRFQs /></ProtectedRoute>} />

      {/* Fallback */}
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}

export default App
