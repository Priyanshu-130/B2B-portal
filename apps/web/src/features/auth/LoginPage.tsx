import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Layers, Loader2, Lock } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { getErrorMessage } from '../../lib/api';
import { FeedbackBanner } from '../../components/ui';

export const LoginPage: React.FC = () => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [tenantSlug, setTenantSlug] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const { login } = useAuth();
  const navigate = useNavigate();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const user = await login(email, password, tenantSlug || undefined);
      if (user.role === 'SUPER_ADMIN') {
        navigate('/super-admin');
      } else if (user.role === 'DEALER') {
        navigate('/dealer');
      } else {
        navigate('/distributor');
      }
    } catch (err) {
      setError(getErrorMessage(err, 'Unable to sign in. Please verify your credentials.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-12">
      <div className="w-full max-w-md space-y-6">
        <div className="text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-brand-600 text-white shadow-sm">
            <Layers className="h-6 w-6" aria-hidden="true" />
          </div>
          <h1 className="mt-4 text-2xl font-bold tracking-tight text-slate-900">
            Sign in to DistroFlow B2B
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Multi-tenant distribution & smart inventory platform
          </p>
        </div>

        <div className="card space-y-5">
          {error && (
            <FeedbackBanner kind="error" message={error} onDismiss={() => setError(null)} />
          )}

          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            <div>
              <label htmlFor="email" className="mb-1.5 block text-sm font-medium text-slate-700">
                Work Email
              </label>
              <input
                id="email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="input-field"
                placeholder="name@company.com"
              />
            </div>

            <div>
              <label
                htmlFor="password"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                Password
              </label>
              <input
                id="password"
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="input-field"
                placeholder="••••••••••••"
              />
            </div>

            <div>
              <label
                htmlFor="tenantSlug"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                Distributor Code <span className="font-normal text-slate-400">(optional)</span>
              </label>
              <input
                id="tenantSlug"
                type="text"
                value={tenantSlug}
                onChange={(e) => setTenantSlug(e.target.value)}
                className="input-field"
                placeholder="e.g. alpha-dist"
              />
            </div>

            <button type="submit" disabled={submitting} className="btn-primary w-full py-2.5">
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" /> Signing in...
                </>
              ) : (
                <>
                  <Lock className="h-4 w-4" /> Sign in securely
                </>
              )}
            </button>
          </form>

          <p className="border-t border-slate-200 pt-4 text-center text-xs text-slate-600">
            New dealer?{' '}
            <Link to="/register" className="font-medium text-brand-600 hover:text-brand-700">
              Request dealer access
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
};
