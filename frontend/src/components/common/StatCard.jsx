import React from 'react'
import { motion } from 'framer-motion'

const StatCard = ({ title, value, icon: Icon, trend, trendUp, color = 'gold' }) => {
  const colorClasses = {
    gold: 'text-accent-gold bg-accent-gold/10',
    green: 'text-status-success bg-status-success/10',
    red: 'text-status-error bg-status-error/10',
    blue: 'text-status-info bg-status-info/10',
    orange: 'text-status-warning bg-status-warning/10',
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3 }}
      className="card card-hover"
    >
      <div className="flex items-start justify-between">
        <div>
          <p className="text-text-muted text-sm font-medium">{title}</p>
          <h3 className="text-2xl font-bold text-white mt-1">{value}</h3>
          {trend && (
            <p className={`text-xs mt-2 font-medium ${trendUp ? 'text-status-success' : 'text-status-error'}`}>
              {trendUp ? '↑' : '↓'} {trend} from last month
            </p>
          )}
        </div>
        <div className={`p-3 rounded-lg ${colorClasses[color]}`}>
          <Icon className="w-5 h-5" />
        </div>
      </div>
    </motion.div>
  )
}

export default StatCard
