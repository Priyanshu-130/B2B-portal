import React from 'react';
import { Outlet } from 'react-router-dom';
import { Activity, BarChart3, Building2, Users } from 'lucide-react';
import { AppShell, type NavItem } from '../../components/layout/AppShell';

const superAdminNav: NavItem[] = [
  {
    label: 'Platform Analytics',
    to: '/super-admin',
    icon: <BarChart3 className="h-4 w-4" aria-hidden="true" />,
  },
  {
    label: 'Distributors',
    to: '/super-admin/distributors',
    icon: <Building2 className="h-4 w-4" aria-hidden="true" />,
  },
  {
    label: 'Users',
    to: '/super-admin/users',
    icon: <Users className="h-4 w-4" aria-hidden="true" />,
  },
  {
    label: 'System Monitoring',
    to: '/super-admin/monitoring',
    icon: <Activity className="h-4 w-4" aria-hidden="true" />,
  },
];

export const SuperAdminLayout: React.FC = () => (
  <AppShell sectionTitle="Super Admin" navItems={superAdminNav}>
    <Outlet />
  </AppShell>
);
