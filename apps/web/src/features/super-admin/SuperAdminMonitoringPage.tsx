import React from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  BrainCircuit,
  Clock,
  Cpu,
  Database,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import { api, getErrorMessage } from '../../lib/api';
import { formatDate, formatNumber, formatUptime } from '../../lib/format';
import type { SystemMonitoringResponse } from '../../types/api';
import { ErrorState, LoadingSkeleton, StatCard, StatusBadge } from '../../components/ui';

export const SuperAdminMonitoringPage: React.FC = () => {
  const { data, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: ['platform-monitoring'],
    queryFn: async () => {
      const res = await api.get<SystemMonitoringResponse>('/platform/monitoring');
      return res.data;
    },
    refetchInterval: 30_000,
  });

  if (isLoading) return <LoadingSkeleton rows={6} />;
  if (error || !data) {
    return (
      <ErrorState
        message={getErrorMessage(error, 'Failed to load system monitoring telemetry.')}
        onRetry={() => refetch()}
      />
    );
  }

  const { health, securityTelemetry, recentAuditEvents } = data;

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">System Monitoring</h1>
          <p className="mt-1 text-sm text-slate-600">
            Live API health, database latency, security telemetry, and immutable audit stream
          </p>
        </div>
        <button
          type="button"
          onClick={() => refetch()}
          disabled={isFetching}
          className="btn-secondary"
        >
          <RefreshCw className={`h-4 w-4 ${isFetching ? 'animate-spin' : ''}`} /> Refresh Telemetry
        </button>
      </div>

      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          title="API Status"
          value={health.status.toUpperCase()}
          subtitle={`Node ${health.nodeVersion}`}
          icon={<Activity className="h-5 w-5" />}
          tone="emerald"
        />
        <StatCard
          title="DB Latency"
          value={`${health.dbLatencyMs} ms`}
          subtitle="PostgreSQL live probe"
          icon={<Database className="h-5 w-5" />}
          tone="indigo"
        />
        <StatCard
          title="Process Uptime"
          value={formatUptime(health.uptimeSeconds)}
          subtitle={`Heap ${health.heapUsedMb} MB / RSS ${health.memoryRssMb} MB`}
          icon={<Clock className="h-5 w-5" />}
          tone="slate"
        />
        <StatCard
          title="Active ML Models"
          value={formatNumber(securityTelemetry.activeMlModels)}
          subtitle="Tenant-isolated models"
          icon={<BrainCircuit className="h-5 w-5" />}
          tone="indigo"
        />
      </section>

      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          title="Active Sessions"
          value={formatNumber(securityTelemetry.activeSessions)}
          subtitle="Unrevoked refresh tokens"
          icon={<Cpu className="h-5 w-5" />}
          tone="indigo"
        />
        <StatCard
          title="Locked Accounts"
          value={formatNumber(securityTelemetry.lockedAccounts)}
          subtitle="Currently under lockout"
          icon={<ShieldAlert className="h-5 w-5" />}
          tone="amber"
        />
        <StatCard
          title="Failed Logins (24h)"
          value={formatNumber(securityTelemetry.failedLogins24h)}
          subtitle="Invalid password attempts"
          icon={<ShieldAlert className="h-5 w-5" />}
          tone="amber"
        />
        <StatCard
          title="Security Denials (24h)"
          value={formatNumber(securityTelemetry.securityDenials24h)}
          subtitle="RBAC / cross-tenant blocks"
          icon={<ShieldAlert className="h-5 w-5" />}
          tone="rose"
        />
      </section>

      <section className="card space-y-3">
        <h2 className="text-base font-semibold text-slate-900">Recent Immutable Audit Events</h2>
        <div className="overflow-x-auto rounded-lg border border-slate-200">
          <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-3 py-2.5">Action</th>
                <th className="px-3 py-2.5">Actor Role</th>
                <th className="px-3 py-2.5">Entity</th>
                <th className="px-3 py-2.5">Outcome</th>
                <th className="px-3 py-2.5">Timestamp</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 bg-white">
              {recentAuditEvents.map((ev) => (
                <tr key={ev.id}>
                  <td className="px-3 py-2.5 font-mono text-xs text-slate-900">{ev.action}</td>
                  <td className="px-3 py-2.5 text-xs text-slate-600">{ev.actor_role}</td>
                  <td className="px-3 py-2.5 text-xs text-slate-600">{ev.entity_type}</td>
                  <td className="px-3 py-2.5">
                    <StatusBadge status={ev.outcome} />
                  </td>
                  <td className="px-3 py-2.5 text-xs text-slate-500">
                    {formatDate(ev.created_at)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
