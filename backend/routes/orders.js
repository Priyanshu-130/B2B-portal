import express from 'express'
import Order from '../models/Order.js'
import Product from '../models/Product.js'
import { protect, adminOnly, retailerOnly } from '../middleware/auth.js'

const router = express.Router()

// @route   GET /api/orders
// @desc    Get all orders (Admin gets all, Retailer gets own)
router.get('/', protect, async (req, res) => {
  try {
    const { status, page = 1, limit = 10 } = req.query
    const query = {}

    if (req.user.role === 'retailer') {
      query.retailer = req.user._id
    }

    if (status && status !== 'all') {
      query.status = status
    }

    const orders = await Order.find(query)
      .populate('retailer', 'name businessName email phone')
      .populate('items.product', 'name category price')
      .limit(limit * 1)
      .skip((page - 1) * limit)
      .sort({ createdAt: -1 })

    const count = await Order.countDocuments(query)

    res.json({
      orders,
      totalPages: Math.ceil(count / limit),
      currentPage: page,
      total: count
    })
  } catch (error) {
    res.status(500).json({ message: error.message })
  }
})

// @route   GET /api/orders/:id
// @desc    Get single order
router.get('/:id', protect, async (req, res) => {
  try {
    const order = await Order.findById(req.params.id)
      .populate('retailer', 'name businessName email phone address')
      .populate('items.product', 'name category price specs')

    if (!order) {
      return res.status(404).json({ message: 'Order not found' })
    }

    if (req.user.role === 'retailer' && order.retailer._id.toString() !== req.user._id.toString()) {
      return res.status(403).json({ message: 'Not authorized' })
    }

    res.json(order)
  } catch (error) {
    res.status(500).json({ message: error.message })
  }
})

// @route   POST /api/orders
// @desc    Create order (Retailer only)
router.post('/', protect, retailerOnly, async (req, res) => {
  try {
    const { items, shippingAddress, notes } = req.body

    let totalAmount = 0
    const orderItems = []

    for (const item of items) {
      const product = await Product.findById(item.productId)
      if (!product) {
        return res.status(404).json({ message: `Product not found: ${item.productId}` })
      }
      if (product.stock < item.quantity) {
        return res.status(400).json({ message: `Insufficient stock for ${product.name}` })
      }

      orderItems.push({
        product: product._id,
        quantity: item.quantity,
        price: product.price
      })

      totalAmount += product.price * item.quantity
    }

    const tax = totalAmount * 0.18
    const shipping = totalAmount > 50000 ? 0 : 1500

    const order = await Order.create({
      retailer: req.user._id,
      items: orderItems,
      totalAmount: totalAmount + tax + shipping,
      tax,
      shipping,
      shippingAddress,
      notes
    })

    // Update stock
    for (const item of items) {
      await Product.findByIdAndUpdate(item.productId, {
        $inc: { stock: -item.quantity }
      })
    }

    await order.populate('items.product')
    res.status(201).json(order)
  } catch (error) {
    res.status(500).json({ message: error.message })
  }
})

// @route   PUT /api/orders/:id/status
// @desc    Update order status (Admin only)
router.put('/:id/status', protect, adminOnly, async (req, res) => {
  try {
    const { status } = req.body
    const order = await Order.findByIdAndUpdate(
      req.params.id,
      { status },
      { new: true }
    ).populate('retailer', 'name businessName email')
      .populate('items.product', 'name category price')

    if (!order) {
      return res.status(404).json({ message: 'Order not found' })
    }

    res.json(order)
  } catch (error) {
    res.status(500).json({ message: error.message })
  }
})

// @route   GET /api/orders/stats/overview
// @desc    Get order statistics
router.get('/stats/overview', protect, adminOnly, async (req, res) => {
  try {
    const totalOrders = await Order.countDocuments()
    const pendingOrders = await Order.countDocuments({ status: 'pending' })
    const deliveredOrders = await Order.countDocuments({ status: 'delivered' })
    const totalRevenue = await Order.aggregate([
      { $match: { status: { $ne: 'rejected' } } },
      { $group: { _id: null, total: { $sum: '$totalAmount' } } }
    ])

    res.json({
      totalOrders,
      pendingOrders,
      deliveredOrders,
      totalRevenue: totalRevenue[0]?.total || 0
    })
  } catch (error) {
    res.status(500).json({ message: error.message })
  }
})

export default router
