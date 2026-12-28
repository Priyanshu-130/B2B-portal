import React from 'react';
import { Outlet } from 'react-router-dom';
import {
  BarChart3,
  Boxes,
  BrainCircuit,
  ClipboardList,
  FileSpreadsheet,
  LayoutDashboard,
  Package,
  Truck,
  Users,
} from 'lucide-react';
import { AppShell, type NavItem } from '../../components/layout/AppShell';

const distributorNav: NavItem[] = [
  {
    label: 'Overview',
    to: '/distributor',
    icon: <LayoutDashboard className="h-4 w-4" aria-hidden="true" />,
  },
  {
    label: 'Product Catalogue',
    to: '/distributor/products',
    icon: <Package className="h-4 w-4" aria-hidden="true" />,
  },
  {
    label: 'Inventory & Ledger',
    to: '/distributor/inventory',
    icon: <Boxes className="h-4 w-4" aria-hidden="true" />,
  },
  {
    label: 'Orders & Billing',
    to: '/distributor/orders',
    icon: <ClipboardList className="h-4 w-4" aria-hidden="true" />,
  },
  {
    label: 'Dealers & Team',
    to: '/distributor/dealers',
    icon: <Users className="h-4 w-4" aria-hidden="true" />,
  },
  {
    label: 'Purchase Orders',
    to: '/distributor/purchase-orders',
    icon: <Truck className="h-4 w-4" aria-hidden="true" />,
  },
  {
    label: 'Tally Import',
    to: '/distributor/tally-import',
    icon: <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />,
  },
  {
    label: 'Demand Forecasting',
    to: '/distributor/forecasting',
    icon: <BrainCircuit className="h-4 w-4" aria-hidden="true" />,
  },
  {
    label: 'Sales Analytics',
    to: '/distributor/analytics',
    icon: <BarChart3 className="h-4 w-4" aria-hidden="true" />,
  },
];

export const DistributorLayout: React.FC = () => (
  <AppShell sectionTitle="Distributor Portal" navItems={distributorNav}>
    <Outlet />
  </AppShell>
);
