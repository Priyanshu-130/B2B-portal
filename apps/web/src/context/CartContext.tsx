import React, { createContext, useContext, useState, useCallback, useMemo } from 'react';

export interface CartItem {
  productId: string;
  sku: string;
  name: string;
  unitPrice: number;
  basePrice: number;
  hasDealerPrice: boolean;
  gstRate: number;
  quantity: number;
  availableStock: number;
}

interface CartContextValue {
  items: CartItem[];
  totalItems: number;
  subtotal: number;
  estimatedTax: number;
  estimatedTotal: number;
  addItem: (item: Omit<CartItem, 'quantity'>, qty?: number) => void;
  updateQuantity: (productId: string, quantity: number) => void;
  removeItem: (productId: string) => void;
  replaceCart: (newItems: CartItem[]) => void;
  clearCart: () => void;
}

const CartContext = createContext<CartContextValue | null>(null);

export const CartProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [items, setItems] = useState<CartItem[]>([]);

  const addItem = useCallback((item: Omit<CartItem, 'quantity'>, qty = 1) => {
    setItems((prev) => {
      const existing = prev.find((i) => i.productId === item.productId);
      if (existing) {
        return prev.map((i) =>
          i.productId === item.productId ? { ...i, quantity: i.quantity + qty } : i
        );
      }
      return [...prev, { ...item, quantity: qty }];
    });
  }, []);

  const updateQuantity = useCallback((productId: string, quantity: number) => {
    if (quantity <= 0) {
      setItems((prev) => prev.filter((i) => i.productId !== productId));
      return;
    }
    setItems((prev) =>
      prev.map((i) => (i.productId === productId ? { ...i, quantity } : i))
    );
  }, []);

  const removeItem = useCallback((productId: string) => {
    setItems((prev) => prev.filter((i) => i.productId !== productId));
  }, []);

  const replaceCart = useCallback((newItems: CartItem[]) => {
    setItems(newItems);
  }, []);

  const clearCart = useCallback(() => setItems([]), []);

  const totals = useMemo(() => {
    let subtotal = 0;
    let estimatedTax = 0;
    let totalItems = 0;
    for (const item of items) {
      const lineSub = item.unitPrice * item.quantity;
      subtotal += lineSub;
      estimatedTax += lineSub * (item.gstRate / 100);
      totalItems += item.quantity;
    }
    return {
      totalItems,
      subtotal: Math.round(subtotal * 100) / 100,
      estimatedTax: Math.round(estimatedTax * 100) / 100,
      estimatedTotal: Math.round((subtotal + estimatedTax) * 100) / 100,
    };
  }, [items]);

  return (
    <CartContext.Provider
      value={{
        items,
        ...totals,
        addItem,
        updateQuantity,
        removeItem,
        replaceCart,
        clearCart,
      }}
    >
      {children}
    </CartContext.Provider>
  );
};

export function useCart(): CartContextValue {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error('useCart must be used within CartProvider');
  return ctx;
}
