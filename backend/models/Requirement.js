import mongoose from 'mongoose'

const requirementSchema = new mongoose.Schema({
  user: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: false
  },
  product: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Product',
    required: false
  },
  productName: {
    type: String,
    required: true,
    trim: true
  },
  category: {
    type: String,
    required: true,
    trim: true
  },
  quantity: {
    type: Number,
    required: true,
    min: 1
  },
  unit: {
    type: String,
    default: 'Units',
    trim: true
  },
  targetPrice: {
    type: Number,
    required: false,
    min: 0
  },
  businessName: {
    type: String,
    required: true,
    trim: true
  },
  buyerName: {
    type: String,
    required: true,
    trim: true
  },
  phone: {
    type: String,
    required: true,
    trim: true
  },
  email: {
    type: String,
    lowercase: true,
    trim: true
  },
  description: {
    type: String,
    trim: true
  },
  status: {
    type: String,
    enum: ['Pending', 'Replied', 'Closed', 'Ordered'],
    default: 'Pending'
  },
  adminQuotePrice: {
    type: Number,
    required: false,
    min: 0
  },
  adminNote: {
    type: String,
    trim: true
  }
}, {
  timestamps: true
})

const Requirement = mongoose.model('Requirement', requirementSchema)
export default Requirement
