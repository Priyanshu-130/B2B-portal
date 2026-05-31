import React from 'react'
import { Link, useLocation } from 'react-router-dom'
import { motion } from 'framer-motion'
import {
  LayoutDashboard,
  Package,
  ShoppingCart,
  Users,
  BarChart3,
  Warehouse,
  ClipboardList,
  Settings,
  LogOut,
  Zap
} from 'lucide-react'
import { useAuth } from '../../context/AuthContext'

const Sidebar = ({ role }) => {
  const location = useLocation()
  const { logout } = useAuth()

  const adminLinks = [
    { name: 'Dashboard', path: '/admin/dashboard', icon: LayoutDashboard },
    { name: 'Products', path: '/admin/products', icon: Package },
    { name: 'Inventory', path: '/admin/inventory', icon: Warehouse },
    { name: 'Orders', path: '/admin/orders', icon: ShoppingCart },
    { name: 'Retailers', path: '/admin/retailers', icon: Users },
    { name: 'Analytics', path: '/admin/analytics', icon: BarChart3 },
    { name: 'Buy Leads (RFQs)', path: '/admin/rfqs', icon: ClipboardList },
  ]

  const retailerLinks = [
    { name: 'Dashboard', path: '/retailer/dashboard', icon: LayoutDashboard },
    { name: 'Products', path: '/retailer/products', icon: Package },
    { name: 'Cart', path: '/retailer/cart', icon: ShoppingCart },
    { name: 'My Orders', path: '/retailer/orders', icon: ClipboardList },
    { name: 'Quotes & RFQs', path: '/retailer/rfqs', icon: ClipboardList },
  ]

  const links = role === 'admin' ? adminLinks : retailerLinks

  return (
    <aside className="w-64 bg-primary-dark border-r border-primary-gray/30 min-h-screen fixed left-0 top-16 flex flex-col">
      <div className="p-4">
        <div className="flex items-center gap-2 mb-6 px-2">
          <div className="w-8 h-8 bg-accent-gold rounded-lg flex items-center justify-center">
            <Zap className="w-5 h-5 text-primary-black" />
          </div>
          <div>
            <p className="text-sm font-bold text-white">Shri Hari Agency</p>
            <p className="text-xs text-text-muted capitalize">{role} Panel</p>
          </div>
        </div>

        <nav className="space-y-1">
          {links.map((link) => {
            const Icon = link.icon
            const isActive = location.pathname === link.path

            return (
              <Link
                key={link.path}
                to={link.path}
                className={`sidebar-item ${isActive ? 'active' : ''}`}
              >
                <Icon className="w-5 h-5" />
                <span className="text-sm font-medium">{link.name}</span>
                {isActive && (
                  <motion.div
                    layoutId="activeIndicator"
                    className="absolute left-0 w-0.5 h-8 bg-accent-gold rounded-r-full"
                  />
                )}
              </Link>
            )
          })}
        </nav>
      </div>

      <div className="mt-auto p-4 border-t border-primary-gray/30">
        <button
          onClick={logout}
          className="w-full flex items-center gap-3 px-4 py-3 rounded-lg text-text-secondary hover:text-status-error hover:bg-status-error/10 transition-all duration-300"
        >
          <LogOut className="w-5 h-5" />
          <span className="text-sm font-medium">Logout</span>
        </button>
      </div>
    </aside>
  )
}

export default Sidebar
