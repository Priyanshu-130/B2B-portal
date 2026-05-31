import mongoose from 'mongoose'

const inventorySchema = new mongoose.Schema({
  product: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Product',
    required: true,
    unique: true
  },
  incoming: {
    type: Number,
    default: 0
  },
  outgoing: {
    type: Number,
    default: 0
  },
  lastRestocked: {
    type: Date,
    default: Date.now
  },
  restockHistory: [{
    quantity: Number,
    date: { type: Date, default: Date.now },
    supplier: String
  }]
}, {
  timestamps: true
})

const Inventory = mongoose.model('Inventory', inventorySchema)
export default Inventory
