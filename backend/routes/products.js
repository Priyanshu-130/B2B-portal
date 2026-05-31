import express from 'express'
import Product from '../models/Product.js'
import { protect, adminOnly } from '../middleware/auth.js'

const router = express.Router()

// @route   GET /api/products/public
// @desc    Get all products publicly for landing page marketplace directory
router.get('/public', async (req, res) => {
  try {
    const { category, search, page = 1, limit = 15 } = req.query
    const query = { isActive: true }

    if (category && category !== 'All') {
      query.category = category
    }

    if (search) {
      query.$or = [
        { name: { $regex: search, $options: 'i' } },
        { category: { $regex: search, $options: 'i' } }
      ]
    }

    const products = await Product.find(query)
      .limit(limit * 1)
      .skip((page - 1) * limit)
      .sort({ createdAt: -1 })

    const count = await Product.countDocuments(query)

    res.json({
      products,
      totalPages: Math.ceil(count / limit),
      currentPage: page,
      total: count
    })
  } catch (error) {
    res.status(500).json({ message: error.message })
  }
})

// @route   GET /api/products
// @desc    Get all products
router.get('/', protect, async (req, res) => {
  try {
    const { category, search, page = 1, limit = 15 } = req.query
    const query = { isActive: true }

    if (category && category !== 'All') {
      query.category = category
    }

    if (search) {
      query.$or = [
        { name: { $regex: search, $options: 'i' } },
        { category: { $regex: search, $options: 'i' } }
      ]
    }

    const products = await Product.find(query)
      .limit(limit * 1)
      .skip((page - 1) * limit)
      .sort({ createdAt: -1 })

    const count = await Product.countDocuments(query)

    res.json({
      products,
      totalPages: Math.ceil(count / limit),
      currentPage: page,
      total: count
    })
  } catch (error) {
    res.status(500).json({ message: error.message })
  }
})

// @route   GET /api/products/:id
// @desc    Get single product
router.get('/:id', protect, async (req, res) => {
  try {
    const product = await Product.findById(req.params.id)
    if (!product) {
      return res.status(404).json({ message: 'Product not found' })
    }
    res.json(product)
  } catch (error) {
    res.status(500).json({ message: error.message })
  }
})

// @route   POST /api/products
// @desc    Create product (Admin only)
router.post('/', protect, adminOnly, async (req, res) => {
  try {
    const product = await Product.create(req.body)
    res.status(201).json(product)
  } catch (error) {
    res.status(500).json({ message: error.message })
  }
})

// @route   PUT /api/products/:id
// @desc    Update product (Admin only)
router.put('/:id', protect, adminOnly, async (req, res) => {
  try {
    const product = await Product.findByIdAndUpdate(
      req.params.id,
      req.body,
      { new: true, runValidators: true }
    )
    if (!product) {
      return res.status(404).json({ message: 'Product not found' })
    }
    res.json(product)
  } catch (error) {
    res.status(500).json({ message: error.message })
  }
})

// @route   DELETE /api/products/:id
// @desc    Delete product (Admin only)
router.delete('/:id', protect, adminOnly, async (req, res) => {
  try {
    const product = await Product.findByIdAndUpdate(req.params.id, { isActive: false })
    if (!product) {
      return res.status(404).json({ message: 'Product not found' })
    }
    res.json({ message: 'Product deleted successfully' })
  } catch (error) {
    res.status(500).json({ message: error.message })
  }
})

// @route   GET /api/products/low-stock
// @desc    Get low stock products
router.get('/low-stock', protect, adminOnly, async (req, res) => {
  try {
    const products = await Product.find({
      $expr: { $lte: ['$stock', '$threshold'] }
    })
    res.json(products)
  } catch (error) {
    res.status(500).json({ message: error.message })
  }
})

export default router
