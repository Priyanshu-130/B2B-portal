import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Building2, MailPlus, Plus, ShieldCheck } from 'lucide-react';
import { api, getErrorMessage } from '../../lib/api';
import { formatCurrency } from '../../lib/format';
import { EmptyState, ErrorState, LoadingSkeleton, StatusBadge } from '../../components/ui';

interface DealerRow {
  id: string;
  dealer_code: string;
  business_name: string;
  gstin?: string | null;
  email: string;
  phone: string;
  credit_limit: string | number;
  outstanding_balance?: string | number;
  status: string;
}

const STAFF_PERMISSIONS = [
  'products:read',
  'products:write',
  'inventory:read',
  'inventory:write',
  'orders:read',
  'orders:write',
  'invoices:read',
  'invoices:write',
  'payments:read',
  'payments:write',
  'sales:read',
  'forecasts:read',
];

export const DistributorDealersPage: React.FC = () => {
  const queryClient = useQueryClient();
  const [dealerCode, setDealerCode] = useState('');
  const [businessName, setBusinessName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [gstin, setGstin] = useState('');
  const [creditLimit, setCreditLimit] = useState('100000');

  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<'DISTRIBUTOR_STAFF' | 'DEALER'>('DISTRIBUTOR_STAFF');
  const [selectedDealerId, setSelectedDealerId] = useState('');
  const [selectedPerms, setSelectedPerms] = useState<string[]>([
    'products:read',
    'inventory:read',
    'orders:read',
  ]);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['distributor-dealers'],
    queryFn: async () => {
      const res = await api.get<{ data: DealerRow[] }>('/dealers');
      return res.data.data;
    },
  });

  const createDealerMutation = useMutation({
    mutationFn: async () => {
      const res = await api.post('/dealers', {
        dealerCode,
        businessName,
        email,
        phone,
        gstin: gstin || undefined,
        creditLimit: Number(creditLimit) || 0,
      });
      return res.data;
    },
    onSuccess: () => {
      setDealerCode('');
      setBusinessName('');
      setEmail('');
      setPhone('');
      setGstin('');
      setFormError(null);
      setFeedback('Dealer onboarded successfully.');
      queryClient.invalidateQueries({ queryKey: ['distributor-dealers'] });
    },
    onError: (err) => setFormError(getErrorMessage(err, 'Failed to create dealer.')),
  });

  const inviteMutation = useMutation({
    mutationFn: async () => {
      const res = await api.post('/auth/invitations', {
        email: inviteEmail,
        role: inviteRole,
        ...(inviteRole === 'DEALER' && selectedDealerId ? { dealerId: selectedDealerId } : {}),
        ...(inviteRole === 'DISTRIBUTOR_STAFF' ? { permissions: selectedPerms } : {}),
      });
      return res.data;
    },
    onSuccess: () => {
      setInviteEmail('');
      setFormError(null);
      setFeedback('Invitation dispatched successfully.');
    },
    onError: (err) => setFormError(getErrorMessage(err, 'Failed to send invitation.')),
  });

  const togglePerm = (p: string) => {
    setSelectedPerms((prev) => (prev.includes(p) ? prev.filter((x) => x !== p) : [...prev, p]));
  };

  if (isLoading) return <LoadingSkeleton rows={6} />;
  if (error) {
    return (
      <ErrorState
        message={getErrorMessage(error, 'Failed to load dealers.')}
        onRetry={() => refetch()}
      />
    );
  }

  const dealers = data ?? [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Dealers & Team Access
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Onboard wholesale dealers, set credit limits, and invite distributor staff with granular RBAC permissions.
        </p>
      </div>

      {feedback && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {feedback}
        </div>
      )}
      {formError && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {formError}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Onboard Dealer */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createDealerMutation.mutate();
          }}
          className="card space-y-4 p-5"
        >
          <div className="flex items-center gap-2">
            <Building2 className="h-5 w-5 text-brand-600" />
            <h2 className="text-base font-semibold text-slate-900">Add New Dealer</h2>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <input
              required
              placeholder="Dealer Code (e.g. DLR-101)"
              value={dealerCode}
              onChange={(e) => setDealerCode(e.target.value)}
              className="input-field"
            />
            <input
              required
              placeholder="Business Name"
              value={businessName}
              onChange={(e) => setBusinessName(e.target.value)}
              className="input-field"
            />
            <input
              required
              type="email"
              placeholder="Dealer Email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="input-field"
            />
            <input
              required
              placeholder="Phone Number"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="input-field"
            />
            <input
              placeholder="GSTIN (optional)"
              value={gstin}
              onChange={(e) => setGstin(e.target.value)}
              className="input-field"
            />
            <input
              type="number"
              min="0"
              placeholder="Credit Limit"
              value={creditLimit}
              onChange={(e) => setCreditLimit(e.target.value)}
              className="input-field"
            />
          </div>
          <button
            type="submit"
            disabled={createDealerMutation.isPending}
            className="btn-primary inline-flex items-center gap-2"
          >
            <Plus className="h-4 w-4" />
            {createDealerMutation.isPending ? 'Saving...' : 'Create Dealer'}
          </button>
        </form>

        {/* Staff / Dealer Invitation */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            inviteMutation.mutate();
          }}
          className="card space-y-4 p-5"
        >
          <div className="flex items-center gap-2">
            <MailPlus className="h-5 w-5 text-brand-600" />
            <h2 className="text-base font-semibold text-slate-900">Invite Staff or Dealer User</h2>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <input
              required
              type="email"
              placeholder="Invitee Email"
              value={inviteEmail}
              onChange={(e) => setInviteEmail(e.target.value)}
              className="input-field"
            />
            <select
              value={inviteRole}
              onChange={(e) => setInviteRole(e.target.value as 'DISTRIBUTOR_STAFF' | 'DEALER')}
              className="input-field"
            >
              <option value="DISTRIBUTOR_STAFF">Distributor Staff</option>
              <option value="DEALER">Dealer User</option>
            </select>
          </div>

          {inviteRole === 'DEALER' ? (
            <select
              value={selectedDealerId}
              onChange={(e) => setSelectedDealerId(e.target.value)}
              className="input-field w-full"
            >
              <option value="">Select linked dealer account...</option>
              {dealers.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.dealer_code} — {d.business_name}
                </option>
              ))}
            </select>
          ) : (
            <div>
              <p className="mb-2 flex items-center gap-1.5 text-xs font-medium text-slate-600">
                <ShieldCheck className="h-3.5 w-3.5" /> Delegated Staff Permissions
              </p>
              <div className="flex flex-wrap gap-1.5">
                {STAFF_PERMISSIONS.map((perm) => (
                  <button
                    key={perm}
                    type="button"
                    onClick={() => togglePerm(perm)}
                    className={`rounded-md border px-2 py-1 text-xs font-medium transition ${
                      selectedPerms.includes(perm)
                        ? 'border-brand-600 bg-brand-50 text-brand-700'
                        : 'border-slate-200 bg-white text-slate-600'
                    }`}
                  >
                    {perm}
                  </button>
                ))}
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={inviteMutation.isPending}
            className="btn-primary inline-flex items-center gap-2"
          >
            <MailPlus className="h-4 w-4" />
            {inviteMutation.isPending ? 'Sending...' : 'Send Invitation'}
          </button>
        </form>
      </div>

      {/* Dealers Table */}
      <div className="card overflow-hidden">
        <div className="border-b border-slate-200 px-5 py-3.5">
          <h2 className="text-sm font-semibold text-slate-900">
            Registered Dealers ({dealers.length})
          </h2>
        </div>
        {dealers.length === 0 ? (
          <EmptyState
            title="No dealers registered yet"
            description="Add your first dealer above to assign custom pricing and accept B2B orders."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50 text-left text-xs font-semibold uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Code</th>
                  <th className="px-4 py-3">Business</th>
                  <th className="px-4 py-3">Contact</th>
                  <th className="px-4 py-3">Credit Limit</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {dealers.map((d) => (
                  <tr key={d.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-mono text-xs font-semibold text-slate-900">
                      {d.dealer_code}
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-medium text-slate-900">{d.business_name}</p>
                      {d.gstin && <p className="text-xs text-slate-500">GSTIN: {d.gstin}</p>}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      <p>{d.email}</p>
                      <p>{d.phone}</p>
                    </td>
                    <td className="px-4 py-3 font-medium text-slate-900">
                      {formatCurrency(Number(d.credit_limit || 0))}
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={d.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
