import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { api, getErrorMessage } from '../../lib/api';
import { formatDate } from '../../lib/format';
import type { PaginationMeta, PlatformUser } from '../../types/api';
import { DataTable, FeedbackBanner, StatusBadge } from '../../components/ui';

export const SuperAdminUsersPage: React.FC = () => {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('all');
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error'; msg: string } | null>(null);
  const queryClient = useQueryClient();

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['platform-users', page, search, status],
    queryFn: async () => {
      const res = await api.get<{ users: PlatformUser[]; pagination: PaginationMeta }>(
        '/platform/users',
        {
          params: {
            page,
            limit: 10,
            search: search || undefined,
            status: status !== 'all' ? status : undefined,
          },
        }
      );
      return res.data;
    },
  });

  const updateStatusMutation = useMutation({
    mutationFn: async (vars: { id: string; status: 'active' | 'disabled'; unlock?: boolean }) => {
      await api.patch(`/platform/users/${vars.id}/status`, {
        status: vars.status,
        unlock: vars.unlock,
      });
    },
    onSuccess: () => {
      setFeedback({ kind: 'success', msg: 'User account status updated.' });
      queryClient.invalidateQueries({ queryKey: ['platform-users'] });
    },
    onError: (err) => {
      setFeedback({ kind: 'error', msg: getErrorMessage(err) });
    },
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">User Management</h1>
        <p className="mt-1 text-sm text-slate-600">
          Inspect user accounts across tenants, unlock locked logins, or revoke access
        </p>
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
              aria-label="Search platform users"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search by name or email..."
              className="input-field pl-9"
            />
          </div>
          <select
            aria-label="Filter users by status"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
            className="input-field w-full sm:w-44"
          >
            <option value="all">All Statuses</option>
            <option value="active">Active</option>
            <option value="disabled">Disabled</option>
          </select>
        </div>

        <DataTable
          loading={isLoading}
          error={error ? getErrorMessage(error) : null}
          onRetry={() => refetch()}
          rows={data?.users ?? []}
          pagination={data?.pagination}
          onPageChange={setPage}
          emptyTitle="No users found"
          emptyDescription="No accounts match your current search filter."
          columns={[
            {
              key: 'user',
              header: 'User',
              render: (u) => (
                <div>
                  <p className="font-medium text-slate-900">{u.full_name}</p>
                  <p className="text-xs text-slate-500">{u.email}</p>
                </div>
              ),
            },
            {
              key: 'role',
              header: 'Role & Tenant',
              render: (u) => (
                <div>
                  <p className="text-xs font-semibold text-slate-800">
                    {u.is_super_admin ? 'SUPER ADMIN' : u.membership_role || 'UNASSIGNED'}
                  </p>
                  <p className="text-xs text-slate-500">{u.tenant_name || 'Platform'}</p>
                </div>
              ),
            },
            {
              key: 'lastLogin',
              header: 'Last Login',
              render: (u) => formatDate(u.last_login_at),
            },
            {
              key: 'status',
              header: 'Status',
              render: (u) => (
                <div className="flex items-center gap-1.5">
                  <StatusBadge status={u.status} />
                  {u.locked_until && new Date(u.locked_until).getTime() > Date.now() && (
                    <StatusBadge status="LOCKED" />
                  )}
                </div>
              ),
            },
            {
              key: 'actions',
              header: 'Actions',
              align: 'right',
              render: (u) => (
                <div className="flex justify-end gap-2">
                  {u.locked_until && new Date(u.locked_until).getTime() > Date.now() && (
                    <button
                      type="button"
                      onClick={() =>
                        updateStatusMutation.mutate({ id: u.id, status: 'active', unlock: true })
                      }
                      className="btn-secondary px-2.5 py-1 text-xs"
                    >
                      Unlock
                    </button>
                  )}
                  {!u.is_super_admin &&
                    (u.status === 'active' ? (
                      <button
                        type="button"
                        onClick={() =>
                          updateStatusMutation.mutate({ id: u.id, status: 'disabled' })
                        }
                        className="btn-secondary px-2.5 py-1 text-xs text-rose-700 hover:bg-rose-50"
                      >
                        Disable
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() =>
                          updateStatusMutation.mutate({ id: u.id, status: 'active', unlock: true })
                        }
                        className="btn-secondary px-2.5 py-1 text-xs text-emerald-700 hover:bg-emerald-50"
                      >
                        Enable
                      </button>
                    ))}
                </div>
              ),
            },
          ]}
        />
      </div>
    </div>
  );
};
