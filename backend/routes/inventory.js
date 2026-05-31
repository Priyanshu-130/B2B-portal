import express from 'express'
import Product from '../models/Product.js'
import Inventory from '../models/Inventory.js'
import { protect, adminOnly } from '../middleware/auth.js'

const router = express.Router()

// @route   GET /api/inventory
// @desc    Get all inventory items
router.get('/', protect, adminOnly, async (req, res) => {
  try {
    const { search, status } = req.query
    const query = {}

    const products = await Product.find(query).sort({ createdAt: -1 })
    const inventoryItems = await Inventory.find().populate('product')

    const inventoryData = products.map(product => {
      const invItem = inventoryItems.find(i => i.product?._id.toString() === product._id.toString())
      return {
        product: {
          id: product._id,
          name: product.name,
          category: product.category,
          price: product.price
        },
        stock: product.stock,
        threshold: product.threshold,
        incoming: invItem?.incoming || 0,
        outgoing: invItem?.outgoing || 0,
        lastRestocked: invItem?.lastRestocked || null
      }
    })

    let filtered = inventoryData
    if (search) {
      filtered = filtered.filter(item =>
        item.product.name.toLowerCase().includes(search.toLowerCase())
      )
    }

    if (status === 'low') {
      filtered = filtered.filter(item => item.stock <= item.threshold)
    } else if (status === 'good') {
      filtered = filtered.filter(item => item.stock > item.threshold)
    }

    res.json(filtered)
  } catch (error) {
    res.status(500).json({ message: error.message })
  }
})

// @route   POST /api/inventory/restock
// @desc    Restock a product
router.post('/restock', protect, adminOnly, async (req, res) => {
  try {
    const { productId, quantity, supplier } = req.body

    const product = await Product.findByIdAndUpdate(
      productId,
      { $inc: { stock: quantity } },
      { new: true }
    )

    if (!product) {
      return res.status(404).json({ message: 'Product not found' })
    }

    let inventory = await Inventory.findOne({ product: productId })
    if (!inventory) {
      inventory = await Inventory.create({ product: productId })
    }

    inventory.incoming += quantity
    inventory.lastRestocked = new Date()
    inventory.restockHistory.push({ quantity, supplier: supplier || 'Unknown' })
    await inventory.save()

    res.json({ message: 'Stock restocked successfully', product })
  } catch (error) {
    res.status(500).json({ message: error.message })
  }
})

// @route   GET /api/inventory/stats
// @desc    Get inventory statistics
router.get('/stats', protect, adminOnly, async (req, res) => {
  try {
    const totalProducts = await Product.countDocuments()
    const lowStock = await Product.countDocuments({
      $expr: { $lte: ['$stock', '$threshold'] }
    })
    const totalStock = await Product.aggregate([
      { $group: { _id: null, total: { $sum: '$stock' } } }
    ])
    const inventoryValue = await Product.aggregate([
      { $group: { _id: null, total: { $sum: { $multiply: ['$stock', '$price'] } } } }
    ])

    res.json({
      totalProducts,
      lowStock,
      totalStock: totalStock[0]?.total || 0,
      inventoryValue: inventoryValue[0]?.total || 0
    })
  } catch (error) {
    res.status(500).json({ message: error.message })
  }
})

export default router
