export const ROLES = {
  ADMIN: 'admin',
  RETAILER: 'retailer'
}

export const ORDER_STATUS = {
  PENDING: 'pending',
  CONFIRMED: 'confirmed',
  DISPATCHED: 'dispatched',
  DELIVERED: 'delivered',
  REJECTED: 'rejected'
}

export const ORDER_STATUS_LABELS = {
  [ORDER_STATUS.PENDING]: 'Pending',
  [ORDER_STATUS.CONFIRMED]: 'Confirmed',
  [ORDER_STATUS.DISPATCHED]: 'Dispatched',
  [ORDER_STATUS.DELIVERED]: 'Delivered',
  [ORDER_STATUS.REJECTED]: 'Rejected'
}

export const LOW_STOCK_THRESHOLD = 10

export const PRODUCT_CATEGORIES = [
  'Inverter Batteries',
  'Ceiling Fans',
  'Stabilizers',
  'Wires & Cables',
  'Coolers',
  'Water Heaters',
  'UPS',
  'Solar Products',
  'Switches & Sockets',
  'LED Lights',
  'MCBs & Distribution Boards',
  'Other Appliances'
]
