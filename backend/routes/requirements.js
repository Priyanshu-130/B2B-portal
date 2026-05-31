import express from 'express'
import jwt from 'jsonwebtoken'
import Requirement from '../models/Requirement.js'
import Product from '../models/Product.js'
import Order from '../models/Order.js'
import User from '../models/User.js'
import { protect, adminOnly, retailerOnly } from '../middleware/auth.js'

const router = express.Router()

// Optional auth helper to check if a guest submission is actually an authenticated user
const optionalAuth = async (req, res, next) => {
  try {
    let token
    if (req.headers.authorization?.startsWith('Bearer')) {
      token = req.headers.authorization.split(' ')[1]
    }
    if (token) {
      const decoded = jwt.verify(token, process.env.JWT_SECRET)
      req.user = await User.findById(decoded.id).select('-password')
    }
  } catch (error) {
    // Ignore invalid token, treat as guest
  }
  next()
}

// @route   POST /api/requirements/public
// @desc    Submit a buy requirement (public or logged-in retailer)
router.post('/public', optionalAuth, async (req, res) => {
  try {
    const {
      productId,
      productName,
      category,
      quantity,
      unit,
      targetPrice,
      businessName,
      buyerName,
      phone,
      email,
      description
    } = req.body

    const requirementData = {
      productName,
      category,
      quantity: Number(quantity),
      unit: unit || 'Units',
      targetPrice: targetPrice ? Number(targetPrice) : undefined,
      businessName,
      buyerName,
      phone,
      email,
      description
    }

    // If a product ID is provided, verify it and store reference
    if (productId) {
      const product = await Product.findById(productId)
      if (product) {
        requirementData.product = product._id
        requirementData.productName = product.name
        requirementData.category = product.category
      }
    }

    // If user is authenticated, link the requirement and auto-fill profile details
    if (req.user) {
      requirementData.user = req.user._id
      requirementData.businessName = req.user.businessName || requirementData.businessName
      requirementData.buyerName = req.user.name || requirementData.buyerName
      requirementData.phone = req.user.phone || requirementData.phone
      requirementData.email = req.user.email || requirementData.email
    }

    const requirement = await Requirement.create(requirementData)
    res.status(201).json(requirement)
  } catch (error) {
    res.status(500).json({ message: error.message })
  }
})

// @route   GET /api/requirements/my-rfqs
// @desc    Get all requirements for the logged-in retailer
router.get('/my-rfqs', protect, retailerOnly, async (req, res) => {
  try {
    const requirements = await Requirement.find({ user: req.user._id })
      .populate('product', 'name category price image specs')
      .sort({ createdAt: -1 })
    res.json(requirements)
  } catch (error) {
    res.status(500).json({ message: error.message })
  }
})

// @route   GET /api/requirements/admin/all
// @desc    Get all RFQ requirements (Admin only)
router.get('/admin/all', protect, adminOnly, async (req, res) => {
  try {
    const requirements = await Requirement.find()
      .populate('user', 'name businessName email phone')
      .populate('product', 'name category price stock threshold')
      .sort({ createdAt: -1 })
    res.json(requirements)
  } catch (error) {
    res.status(500).json({ message: error.message })
  }
})

// @route   PUT /api/requirements/admin/:id/quote
// @desc    Admin replies to RFQ with a custom discount price quote
router.put('/admin/:id/quote', protect, adminOnly, async (req, res) => {
  try {
    const { adminQuotePrice, adminNote } = req.body

    if (!adminQuotePrice || Number(adminQuotePrice) <= 0) {
      return res.status(400).json({ message: 'Please provide a valid quote price.' })
    }

    const requirement = await Requirement.findById(req.params.id)
    if (!requirement) {
      return res.status(404).json({ message: 'Requirement not found' })
    }

    requirement.adminQuotePrice = Number(adminQuotePrice)
    requirement.adminNote = adminNote || ''
    requirement.status = 'Replied'

    await requirement.save()
    res.json(requirement)
  } catch (error) {
    res.status(500).json({ message: error.message })
  }
})

// @route   POST /api/requirements/my-rfqs/:id/accept
// @desc    Retailer accepts custom quote and converts it directly into a standard Order!
router.post('/my-rfqs/:id/accept', protect, retailerOnly, async (req, res) => {
  try {
    const requirement = await Requirement.findById(req.params.id)
    if (!requirement) {
      return res.status(404).json({ message: 'RFQ not found' })
    }

    if (requirement.status !== 'Replied') {
      return res.status(400).json({ message: 'Only RFQs with replied quotes can be accepted.' })
    }

    if (requirement.user?.toString() !== req.user._id.toString()) {
      return res.status(403).json({ message: 'Not authorized to accept this quote.' })
    }

    // Verify product exists and check stock
    let targetProductId = requirement.product
    if (!targetProductId) {
      // Find a matching product by name or default to a generic product if custom
      const matchedProd = await Product.findOne({ name: { $regex: requirement.productName, $options: 'i' } })
      if (!matchedProd) {
        return res.status(400).json({ message: `Product "${requirement.productName}" is a custom request. Please add it to inventory before checkout.` })
      }
      targetProductId = matchedProd._id
    }

    const product = await Product.findById(targetProductId)
    if (!product) {
      return res.status(404).json({ message: 'Associated catalog product not found.' })
    }

    if (product.stock < requirement.quantity) {
      return res.status(400).json({ 
        message: `Insufficient stock for ${product.name}. Available: ${product.stock}, Requested: ${requirement.quantity}` 
      })
    }

    // Calculate B2B Invoice metrics using negotiated custom quote price
    const unitPrice = requirement.adminQuotePrice
    const subtotal = unitPrice * requirement.quantity
    const tax = Math.round(subtotal * 0.18) // 18% GST standard in India for electrical items
    const shipping = subtotal > 50000 ? 0 : 1500 // Free shipping for orders above 50,000 INR
    const totalAmount = subtotal + tax + shipping

    // Generate unique standard order ID
    const randomSuffix = Math.floor(1000 + Math.random() * 9000)
    const orderId = `ORD-RFQ-${randomSuffix}`

    const orderItems = [{
      product: product._id,
      quantity: requirement.quantity,
      price: unitPrice
    }]

    const order = await Order.create({
      orderId,
      retailer: req.user._id,
      items: orderItems,
      totalAmount,
      tax,
      shipping,
      shippingAddress: req.user.address || 'Address provided at registration',
      status: 'pending',
      notes: `Order created from approved RFQ lead. Admin note: ${requirement.adminNote || 'None'}`
    })

    // Deduct stock from the catalog product
    product.stock -= requirement.quantity
    await product.save()

    // Mark the RFQ as Ordered
    requirement.status = 'Ordered'
    await requirement.save()

    await order.populate('items.product')
    res.status(201).json({ order, requirement })
  } catch (error) {
    res.status(500).json({ message: error.message })
  }
})

export default router
