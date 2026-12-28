import type { Request, Response, NextFunction } from 'express';

const requestCounts = new Map<string, number>();
const durationSumMs = new Map<string, number>();
let inFlightRequests = 0;

function normalizeRoute(path: string): string {
  return path
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, ':uuid')
    .replace(/\/\d+(?=\/|$)/g, '/:id');
}

export function metricsMiddleware(req: Request, res: Response, next: NextFunction): void {
  const start = process.hrtime.bigint();
  inFlightRequests++;

  res.on('finish', () => {
    inFlightRequests = Math.max(0, inFlightRequests - 1);
    const elapsedMs = Number(process.hrtime.bigint() - start) / 1_000_000;
    const route = normalizeRoute(req.path || '/');
    const key = `${req.method}|${route}|${res.statusCode}`;
    requestCounts.set(key, (requestCounts.get(key) ?? 0) + 1);
    durationSumMs.set(key, (durationSumMs.get(key) ?? 0) + elapsedMs);
  });

  next();
}

export function renderPrometheusMetrics(): string {
  const lines: string[] = [
    '# HELP http_in_flight_requests Current number of in-flight HTTP requests',
    '# TYPE http_in_flight_requests gauge',
    `http_in_flight_requests ${inFlightRequests}`,
    '# HELP process_uptime_seconds Process uptime in seconds',
    '# TYPE process_uptime_seconds gauge',
    `process_uptime_seconds ${Math.floor(process.uptime())}`,
    '# HELP nodejs_heap_used_bytes Node.js heap memory used in bytes',
    '# TYPE nodejs_heap_used_bytes gauge',
    `nodejs_heap_used_bytes ${process.memoryUsage().heapUsed}`,
    '# HELP http_requests_total Total HTTP requests processed',
    '# TYPE http_requests_total counter',
  ];

  for (const [key, count] of requestCounts.entries()) {
    const [method, route, status] = key.split('|');
    lines.push(
      `http_requests_total{method="${method}",route="${route}",status="${status}"} ${count}`
    );
  }

  lines.push(
    '# HELP http_request_duration_ms_sum Total HTTP request duration in milliseconds',
    '# TYPE http_request_duration_ms_sum counter'
  );
  for (const [key, sum] of durationSumMs.entries()) {
    const [method, route, status] = key.split('|');
    lines.push(
      `http_request_duration_ms_sum{method="${method}",route="${route}",status="${status}"} ${sum.toFixed(2)}`
    );
  }

  return `${lines.join('\n')}\n`;
}
