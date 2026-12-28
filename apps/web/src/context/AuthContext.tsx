import React, { createContext, useContext, useState, useCallback, useEffect } from 'react';
import { api, setAuthTokens } from '../lib/api';
import type { AuthUser } from '../types/api';

interface AuthContextValue {
  user: AuthUser | null;
  isInitializing: boolean;
  login: (email: string, password: string, tenantSlug?: string) => Promise<AuthUser>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isInitializing, setIsInitializing] = useState(true);

  // Attempt silent session restore via HttpOnly refresh cookie on mount
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const refreshRes = await api.post<{ accessToken: string; csrfToken: string }>(
          '/auth/refresh'
        );
        setAuthTokens(refreshRes.data.accessToken, refreshRes.data.csrfToken);
        const meRes = await api.get<{
          auth: {
            userId: string;
            tenantId: string | null;
            dealerId: string | null;
            role: AuthUser['role'];
            permissions: string[];
          };
        }>('/auth/me');
        if (active) {
          setUser({
            id: meRes.data.auth.userId,
            email: '',
            fullName: meRes.data.auth.role.replace('_', ' '),
            role: meRes.data.auth.role,
            tenantId: meRes.data.auth.tenantId,
            dealerId: meRes.data.auth.dealerId,
            permissions: meRes.data.auth.permissions,
          });
        }
      } catch {
        setAuthTokens(null, null);
      } finally {
        if (active) setIsInitializing(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const login = useCallback(async (email: string, password: string, tenantSlug?: string) => {
    const payload: Record<string, string> = { email, password };
    if (tenantSlug && tenantSlug.trim()) {
      payload.tenantSlug = tenantSlug.trim();
    }
    const res = await api.post<{
      accessToken: string;
      csrfToken: string;
      user: AuthUser;
    }>('/auth/login', payload);
    setAuthTokens(res.data.accessToken, res.data.csrfToken);
    setUser(res.data.user);
    return res.data.user;
  }, []);

  const logout = useCallback(async () => {
    try {
      await api.post('/auth/logout');
    } catch {
      // Clear client state even if server session already expired
    } finally {
      setAuthTokens(null, null);
      setUser(null);
    }
  }, []);

  return (
    <AuthContext.Provider value={{ user, isInitializing, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
