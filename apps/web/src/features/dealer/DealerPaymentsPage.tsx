import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, getErrorMessage } from '../../lib/api';
import { formatCurrency, formatDate } from '../../lib/format';
import type { PaginationMeta, PaymentRecord } from '../../types/api';
import { DataTable, StatusBadge } from '../../components/ui';

export const DealerPaymentsPage: React.FC = () => {
  const [page, setPage] = useState(1);

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['dealer-payments', page],
    queryFn: async () => {
      const res = await api.get<{ data: PaymentRecord[]; pagination: PaginationMeta }>(
        '/payments',
        { params: { page, limit: 10 } }
      );
      return res.data;
    },
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Payment History</h1>
        <p className="mt-1 text-sm text-slate-600">
          Verified receipts, payment modes, and bank/UTR reference numbers
        </p>
      </div>

      <section className="card">
        <DataTable
          loading={isLoading}
          error={error ? getErrorMessage(error) : null}
          onRetry={() => refetch()}
          rows={data?.data ?? []}
          pagination={data?.pagination}
          onPageChange={setPage}
          emptyTitle="No payments recorded yet"
          emptyDescription="Payments recorded against your invoices will appear here."
          columns={[
            {
              key: 'payment_number',
              header: 'Receipt #',
              render: (p) => (
                <div>
                  <p className="font-semibold text-slate-900">{p.payment_number}</p>
                  <p className="text-xs text-slate-500">{formatDate(p.created_at)}</p>
                </div>
              ),
            },
            {
              key: 'mode',
              header: 'Mode',
              render: (p) => p.payment_mode,
            },
            {
              key: 'ref',
              header: 'Reference / UTR',
              render: (p) => <span className="font-mono text-xs">{p.reference_number || '—'}</span>,
            },
            {
              key: 'amount',
              header: 'Amount',
              align: 'right',
              render: (p) => <span className="font-semibold text-emerald-700">{formatCurrency(p.amount)}</span>,
            },
            {
              key: 'status',
              header: 'Status',
              render: (p) => <StatusBadge status={p.status} />,
            },
          ]}
        />
      </section>
    </div>
  );
};
