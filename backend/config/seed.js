import User from '../models/User.js'
import Product from '../models/Product.js'
import Inventory from '../models/Inventory.js'
import Order from '../models/Order.js'
import Notification from '../models/Notification.js'

export const seedDatabase = async () => {
  try {
    // Check if seeding is already done
    const userCount = await User.countDocuments()
    if (userCount > 0) {
      console.log('Database already has data. Skipping seeding.')
      return
    }

    console.log('Seeding initial data...')

    // 1. Create Users
    const admin = await User.create({
      name: 'Shri Hari Admin',
      email: 'admin@shrihari.com',
      password: 'admin123', // Will be hashed by User.js pre-save hook
      role: 'admin',
      phone: '+91 98765 43210',
      address: 'Zeromile, Muzaffarpur, Bihar'
    })

    const retailer = await User.create({
      name: 'Apex Electricals',
      email: 'retailer@shrihari.com',
      password: 'retailer123', // Will be hashed by User.js pre-save hook
      role: 'retailer',
      businessName: 'Apex Electricals Ltd',
      phone: '+91 98765 12345',
      address: 'Mithanpura, Muzaffarpur, Bihar',
      status: 'active',
      isVerified: true
    })

    console.log('Seeded Users: Admin & Retailer')

    // 2. Create Products
    const productsData = [
      {
        name: 'V-Guard Prime L150 Inverter Battery',
        category: 'Inverter Batteries',
        price: 14500,
        stock: 45,
        threshold: 10,
        specs: '150Ah, 12V, Tall Tubular',
        description: 'Premium heavy-duty tall tubular battery for long power backups. Low maintenance and high reliability.',
        image: 'https://images.unsplash.com/photo-1620714223084-8fcacc6dfd8d?auto=format&fit=crop&w=400&q=80'
      },
      {
        name: 'V-Guard Gatimaan Ultra Ceiling Fan',
        category: 'Ceiling Fans',
        price: 2800,
        stock: 120,
        threshold: 15,
        specs: '1200mm sweep, 400 RPM, 75W',
        description: 'High-speed decorative ceiling fan with anti-dust coating and superior air delivery.',
        image: 'https://images.unsplash.com/photo-1618941716939-556485cc66fc?auto=format&fit=crop&w=400&q=80'
      },
      {
        name: 'V-Guard VG 400 AC Stabilizer',
        category: 'Stabilizers',
        price: 3200,
        stock: 8, // Low stock on purpose to trigger alerts!
        threshold: 12,
        specs: 'Working range: 170V - 270V, For 1.5 Ton AC',
        description: 'Advanced digital display voltage stabilizer with intelligent time delay system and high-low cut-off.',
        image: 'https://images.unsplash.com/photo-1581092160607-ee22621dd758?auto=format&fit=crop&w=400&q=80'
      },
      {
        name: 'V-Guard Multi-core Wires 1.5 sq mm',
        category: 'Wires & Cables',
        price: 1850,
        stock: 200,
        threshold: 30,
        specs: '90m length, FR (Flame Retardant) PVC',
        description: 'Premium quality multi-strand copper cables for domestic home wiring. Excellent insulation and conductivity.',
        image: 'https://images.unsplash.com/photo-1558494949-ef010cbdcc31?auto=format&fit=crop&w=400&q=80'
      },
      {
        name: 'V-Guard Pebble storage Water Heater',
        category: 'Water Heaters',
        price: 8500,
        stock: 25,
        threshold: 8,
        specs: '25 Litre storage, 5-Star rated, 3kW',
        description: 'Elegant Pebble shape storage water heater with engineered polymer outer body and titanium enriched vitreous enamel tank.',
        image: 'https://images.unsplash.com/photo-1585338107529-13afc5f02586?auto=format&fit=crop&w=400&q=80'
      },
      {
        name: 'V-Guard Sesto LED Panel Light 12W',
        category: 'LED Lights',
        price: 320,
        stock: 500,
        threshold: 50,
        specs: 'Cool Day Light (6500K), Slim Round',
        description: 'Energy-saving recess-mounted slim round LED panel light for corporate offices and home false ceilings.',
        image: 'https://images.unsplash.com/photo-1565814636199-ae8133055c1c?auto=format&fit=crop&w=400&q=80'
      },
      {
        name: 'V-Guard Super G 1500 Home UPS',
        category: 'UPS',
        price: 6500,
        stock: 60,
        threshold: 10,
        specs: '1200VA, Pure Sine Wave Output',
        description: 'Highly efficient intelligent home UPS with battery gravity builder technology and dual-mode charging.',
        image: 'https://images.unsplash.com/photo-1624996379697-f01d168b1a52?auto=format&fit=crop&w=400&q=80'
      },
      {
        name: 'V-Guard Solar Panel 330W Poly',
        category: 'Solar Products',
        price: 11000,
        stock: 15,
        threshold: 5,
        specs: '72 cells, polycrystalline, 24V',
        description: 'High efficiency solar PV module with excellent performance under low-light environments and anti-reflective glass.',
        image: 'https://images.unsplash.com/photo-1509391366360-2e959784a276?auto=format&fit=crop&w=400&q=80'
      },
      {
        name: 'V-Guard Romanzo Modular Switch 10A',
        category: 'Switches & Sockets',
        price: 45,
        stock: 1200,
        threshold: 100,
        specs: '1-Way Switch, 240V AC',
        description: 'Elegant modular switches with silver-alloy contacts and dust-shield technology for extremely long life.',
        image: 'https://images.unsplash.com/photo-1558002038-1055907df827?auto=format&fit=crop&w=400&q=80'
      }
    ]

    const seededProducts = await Product.create(productsData)
    console.log(`Seeded ${seededProducts.length} Products`)

    // 3. Create Inventory records and restock history for each product
    for (const prod of seededProducts) {
      await Inventory.create({
        product: prod._id,
        incoming: 0,
        outgoing: 0,
        lastRestocked: new Date(Date.now() - 5 * 24 * 60 * 60 * 1000), // 5 days ago
        restockHistory: [
          {
            quantity: prod.stock,
            date: new Date(Date.now() - 5 * 24 * 60 * 60 * 1000),
            supplier: 'Shri Hari Agency Manufacturing Plant'
          }
        ]
      })
    }
    console.log('Seeded Inventory tracking for products')

    // 4. Create some Demo Orders
    const orderItems = [
      {
        product: seededProducts[0]._id, // Inverter Battery
        quantity: 5,
        price: seededProducts[0].price
      },
      {
        product: seededProducts[1]._id, // Ceiling Fan
        quantity: 10,
        price: seededProducts[1].price
      }
    ]

    const totalAmount = orderItems.reduce((acc, item) => acc + (item.quantity * item.price), 0)
    const tax = Math.round(totalAmount * 0.18) // 18% GST
    const shipping = 500

    const order1 = await Order.create({
      orderId: 'ORD-4501',
      retailer: retailer._id,
      items: orderItems,
      totalAmount: totalAmount + tax + shipping,
      tax,
      shipping,
      status: 'pending',
      shippingAddress: retailer.address,
      notes: 'Urgent delivery for upcoming festive season stock replenishment.'
    })

    // Create a historical order that was already completed/delivered
    const orderItems2 = [
      {
        product: seededProducts[3]._id, // Wires
        quantity: 20,
        price: seededProducts[3].price
      }
    ]
    const totalAmount2 = orderItems2.reduce((acc, item) => acc + (item.quantity * item.price), 0)
    const tax2 = Math.round(totalAmount2 * 0.18)
    const shipping2 = 250

    const order2 = await Order.create({
      orderId: 'ORD-4502',
      retailer: retailer._id,
      items: orderItems2,
      totalAmount: totalAmount2 + tax2 + shipping2,
      tax: tax2,
      shipping: shipping2,
      status: 'delivered',
      shippingAddress: retailer.address,
      notes: 'Standard monthly replenishment.'
    })

    console.log('Seeded 2 Demo Orders')

    // 5. Create some System Notifications
    await Notification.create({
      user: admin._id,
      title: 'Low Stock Alert',
      message: 'Product "V-Guard VG 400 AC Stabilizer" has fallen below its threshold level.',
      type: 'inventory',
      link: '/admin/inventory'
    })

    await Notification.create({
      user: admin._id,
      title: 'New Order Received',
      message: `A new bulk order (ID: ${order1.orderId}) of Rs. ${order1.totalAmount.toLocaleString()} has been placed by Apex Electricals Ltd.`,
      type: 'order',
      link: '/admin/orders'
    })

    await Notification.create({
      user: retailer._id,
      title: 'Welcome to Shri Hari Agency Portal',
      message: 'Your account has been fully verified. You can now place bulk B2B orders with special distributor pricing.',
      type: 'system',
      link: '/retailer/products'
    })

    await Notification.create({
      user: retailer._id,
      title: 'Order Delivered',
      message: `Your order ${order2.orderId} has been successfully delivered to your warehouse in Muzaffarpur.`,
      type: 'order',
      link: '/retailer/orders'
    })

    console.log('Seeded Initial Notifications')
    console.log('Seeding process completed successfully!')

  } catch (error) {
    console.error('Error seeding database:', error)
  }
}
