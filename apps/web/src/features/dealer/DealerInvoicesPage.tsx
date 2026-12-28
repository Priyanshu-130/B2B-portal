import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { api, getErrorMessage } from '../../lib/api';
import { formatCurrency, formatDate } from '../../lib/format';
import type { InvoiceRecord, PaginationMeta } from '../../types/api';
import { DataTable, StatusBadge } from '../../components/ui';

export const DealerInvoicesPage: React.FC = () => {
  const [page, setPage] = useState(1);

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['dealer-invoices', page],
    queryFn: async () => {
      const res = await api.get<{ data: InvoiceRecord[]; pagination: PaginationMeta }>(
        '/invoices',
        { params: { page, limit: 10 } }
      );
      return res.data;
    },
  });

  const handleDownloadPdf = async (inv: InvoiceRecord) => {
    const res = await api.get<Blob>(`/invoices/${inv.id}/pdf`, { responseType: 'blob' });
    const url = URL.createObjectURL(res.data);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${inv.invoice_number}.pdf`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Invoice History</h1>
        <p className="mt-1 text-sm text-slate-600">
          View issued GST invoices, paid amounts, and remaining balances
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
          emptyTitle="No invoices issued yet"
          emptyDescription="Invoices generated when your orders are fulfilled will appear here."
          columns={[
            {
              key: 'invoice_number',
              header: 'Invoice #',
              render: (inv) => (
                <div>
                  <p className="font-semibold text-slate-900">{inv.invoice_number}</p>
                  <p className="text-xs text-slate-500">{formatDate(inv.issued_at)}</p>
                </div>
              ),
            },
            {
              key: 'grand_total',
              header: 'Invoice Total',
              align: 'right',
              render: (inv) => formatCurrency(inv.grand_total),
            },
            {
              key: 'paid_amount',
              header: 'Paid',
              align: 'right',
              render: (inv) => formatCurrency(inv.paid_amount),
            },
            {
              key: 'balance',
              header: 'Balance Due',
              align: 'right',
              render: (inv) => {
                const due = Math.max(0, Number(inv.grand_total) - Number(inv.paid_amount));
                const handleDownloadPdf = async (inv: InvoiceRecord) => {
    const res = await api.get<Blob>(`/invoices/${inv.id}/pdf`, { responseType: 'blob' });
    const url = URL.createObjectURL(res.data);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${inv.invoice_number}.pdf`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
                  <span className={due > 0 ? 'font-semibold text-rose-600' : 'text-emerald-700'}>
                    {formatCurrency(due)}
                  </span>
                );
              },
            },
            {
              key: 'status',
              header: 'Status',
              render: (inv) => <StatusBadge status={inv.payment_status} />,
            },
            {
              key: 'pdf',
              header: 'GST PDF',
              align: 'right',
              render: (inv) => (
                <button
                  type="button"
                  onClick={() => handleDownloadPdf(inv)}
                  className="btn-secondary px-2.5 py-1 text-xs"
                >
                  <Download className="h-3.5 w-3.5" /> PDF
                </button>
              ),
            },
          ]}
        />
      </section>
    </div>
  );
};
