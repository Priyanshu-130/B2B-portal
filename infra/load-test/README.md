# 1-Million-Product Live Cluster Load Test

This directory contains a repeatable load test harness (`load-test-1m.mjs`) targeting a live **PostgreSQL 16 + OpenSearch + Redis 7 + API** stack.

## Prerequisites
1. Start the full production stack on a Docker-capable host (minimum 8 GB RAM recommended):
   ```bash
   cp .env.docker.example .env
   # Edit .env and replace all REPLACE_WITH_* secrets
   docker compose up -d --build
   ```
2. Obtain valid JWT tokens for a seeded distributor (`LOADTEST_AUTH_TOKEN`) and dealer (`LOADTEST_DEALER_TOKEN`).
3. Run the 1,000,000-product load test:
   ```bash
   API_BASE_URL=http://127.0.0.1:5000/api/v1 \
   SEED_DATABASE_URL=postgresql://b2b_migrator:<PASSWORD>@127.0.0.1:5432/b2b_wholesale \
   LOADTEST_AUTH_TOKEN=<DISTRIBUTOR_JWT> \
   LOADTEST_DEALER_TOKEN=<DEALER_JWT> \
   TOTAL_PRODUCTS=1000000 \
   SEARCH_CONCURRENCY=50 \
   SEARCH_REQUESTS=500 \
   ORDER_CONCURRENCY=20 \
   ORDER_REQUESTS=100 \
   node infra/load-test/load-test-1m.mjs
   ```

## Recorded Metrics
- Total live PostgreSQL product row count & seed duration
- Concurrent product search throughput (req/s), p50 / p95 / p99 latency, and error count
- Concurrent dealer order throughput (req/s), p50 / p95 / p99 latency, and error count
- Process RSS memory, CPU user/system time, and host memory/load averages
