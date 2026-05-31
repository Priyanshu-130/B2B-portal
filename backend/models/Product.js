import mongoose from 'mongoose'

const productSchema = new mongoose.Schema({
  name: {
    type: String,
    required: true,
    trim: true
  },
  category: {
    type: String,
    required: true,
    enum: ['Inverter Batteries', 'Ceiling Fans', 'Stabilizers', 'Wires & Cables', 'Coolers', 'Water Heaters', 'UPS', 'Solar Products', 'Switches & Sockets', 'LED Lights', 'MCBs & Distribution Boards', 'Other Appliances']
  },
  price: {
    type: Number,
    required: true,
    min: 0
  },
  stock: {
    type: Number,
    required: true,
    min: 0,
    default: 0
  },
  threshold: {
    type: Number,
    required: true,
    min: 0,
    default: 10
  },
  specs: {
    type: String,
    trim: true
  },
  description: {
    type: String,
    trim: true
  },
  image: {
    type: String,
    default: ''
  },
  isActive: {
    type: Boolean,
    default: true
  }
}, {
  timestamps: true
})

const Product = mongoose.model('Product', productSchema)
export default Product
