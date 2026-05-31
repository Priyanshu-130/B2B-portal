# V-Guard Wholesale - B2B Management System

A modern full-stack B2B Wholesale Retail Management System for electrical/electronics distributors.

## Tech Stack

### Frontend
- React 18 + Vite
- Tailwind CSS
- Framer Motion
- Recharts (Charts)
- Lucide React (Icons)
- React Hot Toast (Notifications)

### Backend
- Node.js + Express.js
- MongoDB + Mongoose
- JWT Authentication
- bcryptjs (Password hashing)
- express-validator (Input validation)

## Features

### Authentication
- JWT-based authentication
- Role-based access control (Admin / Retailer)
- Secure protected routes

### Retailer Features
- Browse product catalog with search/filter
- Add to cart with quantity management
- Place bulk orders
- Track order status with timeline
- View order history
- View frequently ordered items

### Admin Features
- Powerful dashboard with analytics
- Product management (CRUD)
- Inventory management with low stock alerts
- Order management (Accept/Reject/Dispatch/Deliver)
- Retailer management
- Sales analytics with charts
- Reports and insights

## Color Theme
- Matte Black: #0F0F0F
- Dark Gray: #1A1A1A
- Golden Yellow: #F4B400
- Deep Gold Hover: #D89C00
- White Text: #FFFFFF
- Secondary Text: #BDBDBD

## Project Structure

```
b2b-wholesale-system/
├── frontend/
│   ├── src/
│   │   ├── components/
│   │   │   ├── common/          # Shared components
│   │   │   │   ├── Navbar.jsx
│   │   │   │   ├── Sidebar.jsx
│   │   │   │   ├── StatCard.jsx
│   │   │   │   └── LoadingSkeleton.jsx
│   │   │   ├── admin/           # Admin-specific components
│   │   │   └── retailer/        # Retailer-specific components
│   │   ├── pages/
│   │   │   ├── public/          # Public pages
│   │   │   │   ├── LandingPage.jsx
│   │   │   │   ├── LoginPage.jsx
│   │   │   │   └── SignupPage.jsx
│   │   │   ├── retailer/        # Retailer pages
│   │   │   │   ├── RetailerDashboard.jsx
│   │   │   │   ├── RetailerProducts.jsx
│   │   │   │   ├── CartPage.jsx
│   │   │   │   └── RetailerOrders.jsx
│   │   │   └── admin/           # Admin pages
│   │   │       ├── AdminDashboard.jsx
│   │   │       ├── AdminProducts.jsx
│   │   │       ├── AdminInventory.jsx
│   │   │       ├── AdminOrders.jsx
│   │   │       ├── AdminRetailers.jsx
│   │   │       └── AdminAnalytics.jsx
│   │   ├── context/
│   │   │   └── AuthContext.jsx
│   │   ├── utils/
│   │   │   ├── api.js
│   │   │   ├── constants.js
│   │   │   └── cn.js
│   │   ├── App.jsx
│   │   ├── main.jsx
│   │   └── index.css
│   ├── package.json
│   ├── vite.config.js
│   ├── tailwind.config.js
│   └── index.html
├── backend/
│   ├── config/
│   │   └── db.js
│   ├── models/
│   │   ├── User.js
│   │   ├── Product.js
│   │   ├── Order.js
│   │   ├── Inventory.js
│   │   └── Notification.js
│   ├── routes/
│   │   ├── auth.js
│   │   ├── products.js
│   │   ├── orders.js
│   │   ├── retailers.js
│   │   └── inventory.js
│   ├── middleware/
│   │   └── auth.js
│   ├── server.js
│   ├── package.json
│   └── .env
└── README.md
```

## Getting Started

### Prerequisites
- Node.js 18+
- MongoDB (local or Atlas)

### Installation

1. Clone the repository
2. Install frontend dependencies:
```bash
cd frontend
npm install
```

3. Install backend dependencies:
```bash
cd backend
npm install
```

4. Set up environment variables in `backend/.env`:
```
PORT=5000
MONGODB_URI=mongodb://localhost:27017/b2b_wholesale
JWT_SECRET=your_super_secret_key
NODE_ENV=development
```

5. Start the backend:
```bash
cd backend
npm run dev
```

6. Start the frontend:
```bash
cd frontend
npm run dev
```

## Demo Credentials

- **Admin**: admin@vguard.com / admin123
- **Retailer**: retailer@demo.com / retailer123

## License

MIT License
