import React from 'react';
import { Outlet } from 'react-router-dom';
import {
  ClipboardList,
  CreditCard,
  FileText,
  PackageSearch,
  ShoppingCart,
} from 'lucide-react';
import { AppShell, type NavItem } from '../../components/layout/AppShell';
import { useCart } from '../../context/CartContext';

export const DealerLayout: React.FC = () => {
  const { totalItems } = useCart();

  const dealerNav: NavItem[] = [
    {
      label: 'Product Catalogue',
      to: '/dealer',
      icon: <PackageSearch className="h-4 w-4" aria-hidden="true" />,
    },
    {
      label: 'Cart & Bulk Order',
      to: '/dealer/cart',
      icon: <ShoppingCart className="h-4 w-4" aria-hidden="true" />,
      badge: totalItems,
    },
    {
      label: 'Order History',
      to: '/dealer/orders',
      icon: <ClipboardList className="h-4 w-4" aria-hidden="true" />,
    },
    {
      label: 'Invoice History',
      to: '/dealer/invoices',
      icon: <FileText className="h-4 w-4" aria-hidden="true" />,
    },
    {
      label: 'Payment History',
      to: '/dealer/payments',
      icon: <CreditCard className="h-4 w-4" aria-hidden="true" />,
    },
  ];

  return (
    <AppShell sectionTitle="Dealer Portal" navItems={dealerNav}>
      <Outlet />
    </AppShell>
  );
};
