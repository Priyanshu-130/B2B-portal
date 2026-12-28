import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Layers, Loader2 } from 'lucide-react';
import { api, getErrorMessage } from '../../lib/api';
import { FeedbackBanner } from '../../components/ui';

export const RegisterDealerPage: React.FC = () => {
  const [form, setForm] = useState({
    tenantSlug: '',
    fullName: '',
    businessName: '',
    email: '',
    phone: '',
    gstin: '',
    password: '',
  });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    setSubmitting(true);
    try {
      const payload = {
        ...form,
        gstin: form.gstin.trim() || undefined,
      };
      const res = await api.post<{ message: string; dealerCode: string }>(
        '/auth/register',
        payload
      );
      setSuccess(`${res.data.message} Reference code: ${res.data.dealerCode}`);
    } catch (err) {
      setError(getErrorMessage(err, 'Registration failed.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-12">
      <div className="w-full max-w-lg space-y-6">
        <div className="text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-brand-600 text-white">
            <Layers className="h-6 w-6" aria-hidden="true" />
          </div>
          <h1 className="mt-4 text-2xl font-bold text-slate-900">Dealer Registration</h1>
          <p className="mt-1 text-sm text-slate-600">
            Apply for wholesale purchasing access under your distributor
          </p>
        </div>

        <div className="card space-y-4">
          {error && <FeedbackBanner kind="error" message={error} onDismiss={() => setError(null)} />}
          {success && <FeedbackBanner kind="success" message={success} />}

          <form onSubmit={handleSubmit} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label htmlFor="reg-slug" className="mb-1 block text-sm font-medium text-slate-700">
                Distributor Slug
              </label>
              <input
                id="reg-slug"
                required
                value={form.tenantSlug}
                onChange={(e) => setForm({ ...form, tenantSlug: e.target.value })}
                className="input-field"
                placeholder="e.g. alpha-dist"
              />
            </div>

            <div>
              <label htmlFor="reg-name" className="mb-1 block text-sm font-medium text-slate-700">
                Full Name
              </label>
              <input
                id="reg-name"
                required
                value={form.fullName}
                onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                className="input-field"
              />
            </div>

            <div>
              <label htmlFor="reg-biz" className="mb-1 block text-sm font-medium text-slate-700">
                Business Name
              </label>
              <input
                id="reg-biz"
                required
                value={form.businessName}
                onChange={(e) => setForm({ ...form, businessName: e.target.value })}
                className="input-field"
              />
            </div>

            <div>
              <label htmlFor="reg-email" className="mb-1 block text-sm font-medium text-slate-700">
                Email
              </label>
              <input
                id="reg-email"
                type="email"
                required
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className="input-field"
              />
            </div>

            <div>
              <label htmlFor="reg-phone" className="mb-1 block text-sm font-medium text-slate-700">
                Phone
              </label>
              <input
                id="reg-phone"
                required
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                className="input-field"
              />
            </div>

            <div>
              <label htmlFor="reg-gstin" className="mb-1 block text-sm font-medium text-slate-700">
                GSTIN <span className="font-normal text-slate-400">(optional)</span>
              </label>
              <input
                id="reg-gstin"
                value={form.gstin}
                onChange={(e) => setForm({ ...form, gstin: e.target.value })}
                className="input-field"
              />
            </div>

            <div>
              <label htmlFor="reg-pw" className="mb-1 block text-sm font-medium text-slate-700">
                Password (min 12 chars)
              </label>
              <input
                id="reg-pw"
                type="password"
                required
                minLength={12}
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                className="input-field"
              />
            </div>

            <div className="sm:col-span-2">
              <button type="submit" disabled={submitting} className="btn-primary w-full py-2.5">
                {submitting && <Loader2 className="h-4 w-4 animate-spin" />} Submit Dealer Application
              </button>
            </div>
          </form>

          <p className="border-t border-slate-200 pt-4 text-center text-xs text-slate-600">
            Already approved?{' '}
            <Link to="/login" className="font-medium text-brand-600 hover:text-brand-700">
              Back to Sign in
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
};
