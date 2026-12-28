import React, { useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, LogOut, Menu, ShoppingCart, X, Layers } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useCart } from '../../context/CartContext';
import { api } from '../../lib/api';

interface NotificationRow {
  id: string;
  title?: string;
  message: string;
  is_read: boolean;
  created_at: string;
}

export interface NavItem {
  label: string;
  to: string;
  icon: React.ReactNode;
  badge?: number;
}

export const AppShell: React.FC<{
  sectionTitle: string;
  navItems: NavItem[];
  children: React.ReactNode;
}> = ({ sectionTitle, navItems, children }) => {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const { user, logout } = useAuth();
  const { totalItems } = useCart();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const notifQuery = useQuery({
    queryKey: ['notifications', user?.role],
    enabled: Boolean(user && user.role !== 'SUPER_ADMIN'),
    queryFn: async () => {
      const res = await api.get<{ data: NotificationRow[] }>('/notifications');
      return res.data.data;
    },
    refetchInterval: 60_000,
  });

  const markReadMutation = useMutation({
    mutationFn: async (id: string) => {
      await api.patch(`/notifications/${id}/read`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['notifications', user?.role] });
    },
  });

  const notifications = notifQuery.data ?? [];
  const unreadCount = notifications.filter((n) => !n.is_read).length;

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const renderNav = (closeOnClick = false) => (
    <nav aria-label={`${sectionTitle} navigation`} className="flex-1 space-y-1 px-3 py-4">
      {navItems.map((item) => (
        <NavLink
          key={item.to}
          to={item.to}
          end
          onClick={() => closeOnClick && setMobileOpen(false)}
          className={({ isActive }) =>
            `flex items-center justify-between rounded-lg px-3 py-2.5 text-sm font-medium transition ${
              isActive
                ? 'bg-brand-50 text-brand-700'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            }`
          }
        >
          <span className="flex items-center gap-3">
            {item.icon}
            <span>{item.label}</span>
          </span>
          {item.badge !== undefined && item.badge > 0 && (
            <span className="rounded-full bg-brand-600 px-2 py-0.5 text-xs font-semibold text-white">
              {item.badge}
            </span>
          )}
        </NavLink>
      ))}
    </nav>
  );

  return (
    <div className="min-h-screen bg-slate-50 lg:flex">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-brand-600 focus:px-4 focus:py-2 focus:text-sm focus:text-white"
      >
        Skip to main content
      </a>

      {/* Desktop Sidebar */}
      <aside className="hidden w-64 shrink-0 flex-col border-r border-slate-200 bg-white lg:flex">
        <div className="flex h-16 items-center gap-2.5 border-b border-slate-200 px-5">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand-600 text-white">
            <Layers className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <p className="text-sm font-bold text-slate-900">DistroFlow B2B</p>
            <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
              {sectionTitle}
            </p>
          </div>
        </div>
        {renderNav(false)}
        <div className="border-t border-slate-200 p-4">
          <div className="mb-3">
            <p className="truncate text-sm font-medium text-slate-900">
              {user?.fullName || user?.email}
            </p>
            <p className="text-xs text-slate-500">{user?.role.replace('_', ' ')}</p>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="btn-secondary w-full justify-center text-xs"
          >
            <LogOut className="h-4 w-4" /> Sign out
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden" role="dialog" aria-modal="true">
          <div
            className="fixed inset-0 bg-slate-900/50"
            onClick={() => setMobileOpen(false)}
          />
          <div className="relative z-10 flex w-72 max-w-full flex-col bg-white shadow-xl">
            <div className="flex h-16 items-center justify-between border-b border-slate-200 px-5">
              <span className="text-sm font-bold text-slate-900">DistroFlow B2B</span>
              <button
                type="button"
                aria-label="Close navigation menu"
                onClick={() => setMobileOpen(false)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {renderNav(true)}
            <div className="border-t border-slate-200 p-4">
              <button type="button" onClick={handleLogout} className="btn-secondary w-full text-xs">
                <LogOut className="h-4 w-4" /> Sign out
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between border-b border-slate-200 bg-white/95 px-4 backdrop-blur lg:px-8">
          <div className="flex items-center gap-3">
            <button
              type="button"
              aria-label="Open navigation menu"
              onClick={() => setMobileOpen(true)}
              className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <span className="text-sm font-semibold text-slate-800">{sectionTitle}</span>
          </div>
          <div className="flex items-center gap-3">
            {user && user.role !== 'SUPER_ADMIN' && (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setNotifOpen((o) => !o)}
                  aria-label="Notifications"
                  className="btn-secondary relative px-2.5 py-1.5 text-xs"
                >
                  <Bell className="h-4 w-4" />
                  {unreadCount > 0 && (
                    <span className="rounded-full bg-red-600 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                      {unreadCount}
                    </span>
                  )}
                </button>
                {notifOpen && (
                  <div className="absolute right-0 mt-2 w-80 rounded-xl border border-slate-200 bg-white p-3 shadow-lg">
                    <div className="mb-2 flex items-center justify-between border-b border-slate-100 pb-2">
                      <span className="text-xs font-semibold text-slate-900">Notifications</span>
                      <button
                        type="button"
                        onClick={() => setNotifOpen(false)}
                        className="text-xs text-slate-500 hover:text-slate-700"
                      >
                        Close
                      </button>
                    </div>
                    {notifications.length === 0 ? (
                      <p className="py-4 text-center text-xs text-slate-500">No notifications yet.</p>
                    ) : (
                      <ul className="max-h-64 space-y-2 overflow-y-auto">
                        {notifications.slice(0, 10).map((n) => (
                          <li
                            key={n.id}
                            className={`rounded-lg p-2 text-xs ${
                              n.is_read ? 'bg-slate-50 text-slate-600' : 'bg-brand-50 text-slate-900'
                            }`}
                          >
                            <p className="font-medium">{n.title || 'System Alert'}</p>
                            <p className="mt-0.5 text-[11px]">{n.message}</p>
                            {!n.is_read && (
                              <button
                                type="button"
                                onClick={() => markReadMutation.mutate(n.id)}
                                className="mt-1 text-[11px] font-semibold text-brand-700 hover:underline"
                              >
                                Mark as read
                              </button>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </div>
            )}
            {user?.role === 'DEALER' && (
              <button
                type="button"
                onClick={() => navigate('/dealer/cart')}
                className="btn-secondary relative px-3 py-1.5 text-xs"
                aria-label={`View cart with ${totalItems} items`}
              >
                <ShoppingCart className="h-4 w-4" />
                <span className="hidden sm:inline">Cart</span>
                {totalItems > 0 && (
                  <span className="rounded-full bg-brand-600 px-1.5 py-0.5 text-[11px] font-semibold text-white">
                    {totalItems}
                  </span>
                )}
              </button>
            )}
            <span className="hidden rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-700 sm:inline-block">
              {user?.role.replace('_', ' ')}
            </span>
          </div>
        </header>

        <main id="main-content" className="mx-auto w-full max-w-7xl flex-1 p-4 sm:p-6 lg:p-8">
          {children}
        </main>
      </div>
    </div>
  );
};
