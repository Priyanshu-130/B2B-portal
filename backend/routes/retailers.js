import express from 'express'
import User from '../models/User.js'
import Order from '../models/Order.js'
import { protect, adminOnly } from '../middleware/auth.js'

const router = express.Router()

// @route   GET /api/retailers
// @desc    Get all retailers
router.get('/', protect, adminOnly, async (req, res) => {
  try {
    const { search, status, page = 1, limit = 10 } = req.query
    const query = { role: 'retailer' }

    if (status && status !== 'all') {
      query.status = status
    }

    if (search) {
      query.$or = [
        { name: { $regex: search, $options: 'i' } },
        { businessName: { $regex: search, $options: 'i' } },
        { email: { $regex: search, $options: 'i' } }
      ]
    }

    const retailers = await User.find(query)
      .select('-password')
      .limit(limit * 1)
      .skip((page - 1) * limit)
      .sort({ createdAt: -1 })

    const retailersWithStats = await Promise.all(
      retailers.map(async (retailer) => {
        const orders = await Order.find({ retailer: retailer._id })
        const totalSpent = orders.reduce((sum, order) => sum + order.totalAmount, 0)
        return {
          ...retailer.toObject(),
          orders: orders.length,
          totalSpent
        }
      })
    )

    const count = await User.countDocuments(query)

    res.json({
      retailers: retailersWithStats,
      totalPages: Math.ceil(count / limit),
      currentPage: page,
      total: count
    })
  } catch (error) {
    res.status(500).json({ message: error.message })
  }
})

// @route   GET /api/retailers/:id
// @desc    Get single retailer
router.get('/:id', protect, adminOnly, async (req, res) => {
  try {
    const retailer = await User.findById(req.params.id).select('-password')
    if (!retailer || retailer.role !== 'retailer') {
      return res.status(404).json({ message: 'Retailer not found' })
    }

    const orders = await Order.find({ retailer: retailer._id })
      .populate('items.product', 'name category price')
      .sort({ createdAt: -1 })

    const totalSpent = orders.reduce((sum, order) => sum + order.totalAmount, 0)

    res.json({
      ...retailer.toObject(),
      orders,
      totalSpent,
      orderCount: orders.length
    })
  } catch (error) {
    res.status(500).json({ message: error.message })
  }
})

// @route   PUT /api/retailers/:id/status
// @desc    Update retailer status
router.put('/:id/status', protect, adminOnly, async (req, res) => {
  try {
    const { status } = req.body
    const retailer = await User.findByIdAndUpdate(
      req.params.id,
      { status },
      { new: true }
    ).select('-password')

    if (!retailer) {
      return res.status(404).json({ message: 'Retailer not found' })
    }

    res.json(retailer)
  } catch (error) {
    res.status(500).json({ message: error.message })
  }
})

export default router
