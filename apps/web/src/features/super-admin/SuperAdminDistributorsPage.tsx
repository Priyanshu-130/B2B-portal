import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, Plus, Search } from 'lucide-react';
import { api, getErrorMessage } from '../../lib/api';
import { formatDate, formatNumber } from '../../lib/format';
import type { PaginationMeta, PlatformTenant } from '../../types/api';
import { DataTable, FeedbackBanner, Modal, StatusBadge } from '../../components/ui';

export const SuperAdminDistributorsPage: React.FC = () => {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error'; msg: string } | null>(null);

  const [form, setForm] = useState({
    name: '',
    slug: '',
    gstin: '',
    ownerName: '',
    ownerEmail: '',
    ownerPhone: '',
    ownerPassword: '',
  });

  const queryClient = useQueryClient();

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['platform-tenants', page, search, statusFilter],
    queryFn: async () => {
      const res = await api.get<{ tenants: PlatformTenant[]; pagination: PaginationMeta }>(
        '/platform/tenants',
        {
          params: {
            page,
            limit: 10,
            search: search || undefined,
            status: statusFilter !== 'all' ? statusFilter : undefined,
          },
        }
      );
      return res.data;
    },
  });

  const createMutation = useMutation({
    mutationFn: async () => {
      await api.post('/platform/tenants', {
        name: form.name,
        slug: form.slug,
        gstin: form.gstin || undefined,
        owner: {
          fullName: form.ownerName,
          email: form.ownerEmail,
          phone: form.ownerPhone,
          password: form.ownerPassword,
        },
      });
    },
    onSuccess: () => {
      setModalOpen(false);
      setForm({
        name: '',
        slug: '',
        gstin: '',
        ownerName: '',
        ownerEmail: '',
        ownerPhone: '',
        ownerPassword: '',
      });
      setFeedback({ kind: 'success', msg: 'Distributor tenant provisioned successfully.' });
      queryClient.invalidateQueries({ queryKey: ['platform-tenants'] });
    },
    onError: (err) => {
      setFeedback({ kind: 'error', msg: getErrorMessage(err, 'Failed to create distributor.') });
    },
  });

  const statusMutation = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: 'active' | 'suspended' }) => {
      await api.patch(`/platform/tenants/${id}/status`, { status });
    },
    onSuccess: () => {
      setFeedback({ kind: 'success', msg: 'Distributor status updated.' });
      queryClient.invalidateQueries({ queryKey: ['platform-tenants'] });
    },
    onError: (err) => {
      setFeedback({ kind: 'error', msg: getErrorMessage(err) });
    },
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Distributor Management
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Provision independent distributor tenants and control account status
          </p>
        </div>
        <button type="button" onClick={() => setModalOpen(true)} className="btn-primary">
          <Plus className="h-4 w-4" /> Provision Distributor
        </button>
      </div>

      {feedback && (
        <FeedbackBanner
          kind={feedback.kind}
          message={feedback.msg}
          onDismiss={() => setFeedback(null)}
        />
      )}

      <div className="card space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              type="search"
              aria-label="Search distributors"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search by distributor name or slug..."
              className="input-field pl-9"
            />
          </div>
          <select
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            className="input-field w-full sm:w-44"
          >
            <option value="all">All Statuses</option>
            <option value="active">Active</option>
            <option value="suspended">Suspended</option>
            <option value="onboarding">Onboarding</option>
          </select>
        </div>

        <DataTable
          loading={isLoading}
          error={error ? getErrorMessage(error) : null}
          onRetry={() => refetch()}
          rows={data?.tenants ?? []}
          pagination={data?.pagination}
          onPageChange={setPage}
          emptyTitle="No distributors found"
          emptyDescription="Provision your first distributor tenant to get started."
          columns={[
            {
              key: 'name',
              header: 'Distributor',
              render: (t) => (
                <div>
                  <p className="font-semibold text-slate-900">{t.name}</p>
                  <p className="text-xs text-slate-500">
                    /{t.slug} {t.gstin ? `· ${t.gstin}` : ''}
                  </p>
                </div>
              ),
            },
            {
              key: 'counts',
              header: 'Products / Dealers / Orders',
              render: (t) =>
                `${formatNumber(t.product_count)} SKUs · ${formatNumber(t.dealer_count)} dealers · ${formatNumber(t.order_count)} orders`,
            },
            {
              key: 'created',
              header: 'Created',
              render: (t) => formatDate(t.created_at),
            },
            {
              key: 'status',
              header: 'Status',
              render: (t) => <StatusBadge status={t.status} />,
            },
            {
              key: 'actions',
              header: 'Action',
              align: 'right',
              render: (t) =>
                t.status === 'active' ? (
                  <button
                    type="button"
                    disabled={statusMutation.isPending}
                    onClick={() => statusMutation.mutate({ id: t.id, status: 'suspended' })}
                    className="btn-secondary px-3 py-1 text-xs text-rose-700 hover:bg-rose-50"
                  >
                    Suspend
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={statusMutation.isPending}
                    onClick={() => statusMutation.mutate({ id: t.id, status: 'active' })}
                    className="btn-secondary px-3 py-1 text-xs text-emerald-700 hover:bg-emerald-50"
                  >
                    Activate
                  </button>
                ),
            },
          ]}
        />
      </div>

      <Modal open={modalOpen} title="Provision New Distributor" onClose={() => setModalOpen(false)}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createMutation.mutate();
          }}
          className="space-y-3"
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="t-name" className="mb-1 block text-xs font-medium text-slate-700">
                Distributor Name
              </label>
              <input
                id="t-name"
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="input-field"
              />
            </div>
            <div>
              <label htmlFor="t-slug" className="mb-1 block text-xs font-medium text-slate-700">
                Tenant Slug
              </label>
              <input
                id="t-slug"
                required
                pattern="[a-z0-9-]+"
                value={form.slug}
                onChange={(e) => setForm({ ...form, slug: e.target.value.toLowerCase() })}
                className="input-field"
                placeholder="acme-dist"
              />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="t-gstin" className="mb-1 block text-xs font-medium text-slate-700">
                GSTIN (optional)
              </label>
              <input
                id="t-gstin"
                value={form.gstin}
                onChange={(e) => setForm({ ...form, gstin: e.target.value })}
                className="input-field"
              />
            </div>
            <div>
              <label htmlFor="o-name" className="mb-1 block text-xs font-medium text-slate-700">
                Owner Full Name
              </label>
              <input
                id="o-name"
                required
                value={form.ownerName}
                onChange={(e) => setForm({ ...form, ownerName: e.target.value })}
                className="input-field"
              />
            </div>
            <div>
              <label htmlFor="o-phone" className="mb-1 block text-xs font-medium text-slate-700">
                Owner Phone
              </label>
              <input
                id="o-phone"
                required
                value={form.ownerPhone}
                onChange={(e) => setForm({ ...form, ownerPhone: e.target.value })}
                className="input-field"
              />
            </div>
            <div>
              <label htmlFor="o-email" className="mb-1 block text-xs font-medium text-slate-700">
                Owner Email
              </label>
              <input
                id="o-email"
                type="email"
                required
                value={form.ownerEmail}
                onChange={(e) => setForm({ ...form, ownerEmail: e.target.value })}
                className="input-field"
              />
            </div>
            <div>
              <label htmlFor="o-pass" className="mb-1 block text-xs font-medium text-slate-700">
                Initial Password (12+ chars)
              </label>
              <input
                id="o-pass"
                type="password"
                required
                minLength={12}
                value={form.ownerPassword}
                onChange={(e) => setForm({ ...form, ownerPassword: e.target.value })}
                className="input-field"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-3">
            <button type="button" onClick={() => setModalOpen(false)} className="btn-secondary">
              Cancel
            </button>
            <button type="submit" disabled={createMutation.isPending} className="btn-primary">
              {createMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />} Create
              Distributor
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
