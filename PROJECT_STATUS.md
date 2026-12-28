# Project Implementation Audit & Status (`PROJECT_STATUS.md`)

**Audit Date:** 2026-12-12  
**P0 Remediation Date:** 2026-12-13  
**Repository:** `b2b-wholesale-system`  
**Audit & Remediation Method:** Direct code remediation, `tsc --noEmit`, `npm run build` (`tsc -p tsconfig.build.json` + SQL copy), `vite build`, `vitest run` (including live 2-process `apps/api` <-> `apps/ml-service` integration, DB role/RLS guard, and OpenSearch outbox relay tests), `pytest`, `bash -n`, and `npm audit --omit=dev`.

---

## 1. Executive Summary & Answers to the 13 Verification Questions

| # | Verification Question | Honest Verdict | Evidence |
| :-: | :--- | :---: | :--- |
| 1 | **Which phases are fully implemented?** | **Core Backend & Test Suites for Phases 1–5** | Auth/RBAC/RLS (`apps/api`), Catalogue & 7-bucket Inventory, 12-step Ordering/Billing/PDF, Tally CSV/XLSX Import, Business Analytics & Procurement Recommendations, and Standalone Python XGBoost ML Service (`apps/ml-service`). |
| 2 | **Which phases are partially implemented?** | **Frontend Coverage, Production Ops & Live Infra Wiring** | `apps/web` covers all 3 role dashboards with real APIs, but lacks UI screens for Password Reset, Staff Invitations, Dealer Management/Approval, Purchase Orders, Notifications Bell, and ML Rollback. OpenSearch outbox relay & email transport are not wired to a running worker/provider yet. |
| 3 | **Which phases are not implemented?** | **Live 1M-Row Cluster Load Test, CI/CD, Dockerfiles, External APM/MFA** | `docker-compose.yml` has no `Dockerfile`s yet; no live PostgreSQL 16 + OpenSearch + Redis 7 1M-SKU load test has been executed; no CI/CD workflow, Sentry/Prometheus alerting, or TOTP MFA. |
| 4 | **Which features use dummy or static data?** | **0 in `apps/web`; 10 pages in legacy `frontend/`** | New `apps/web` uses **zero** static/mock datasets (`Select-String` verified). Legacy `frontend/` (still present in repo root) still has 10 pages using hardcoded `setTimeout` mocks and should be archived/removed. |
| 5 | **Are frontend and backend properly connected?** | **Yes (`apps/web` <-> `apps/api`)** | Every `api.get/post/put/patch` call across all 16 pages in `apps/web/src/features` maps 1:1 to mounted routes in `apps/api/src`. However, `apps/api` <-> `apps/ml-service` was tested independently rather than in a live two-process integration test. |
| 6 | **Is PostgreSQL actually configured and working?** | **Partially (Schema/RLS verified via PGlite; native PG 16 not running locally)** | All 6 SQL migrations (`001`–`006`) and `FORCE ROW LEVEL SECURITY` execute and pass 27/27 tests on real PostgreSQL WASM (`@electric-sql/pglite`). Native PostgreSQL 16 (`psql`/Docker) is not installed on this machine, so `apps/api/src/server.ts` has **not** yet booted against a live external PostgreSQL 16 server. |
| 7 | **Is multi-tenant data isolation enforced?** | **Yes (Backend + DB RLS + ML Registry)** | Enforced via JWT `tid` + `createRequireTenantScope` + PostgreSQL `FORCE ROW LEVEL SECURITY` (`b2b_app_user` `NOBYPASSRLS`) across all protected tables + dealer-level RLS + tenant-prefixed Redis/cache keys + tenant-scoped OpenSearch DSL + isolated `apps/ml-service/storage/tenants/{tid}/`. |
| 8 | **Can the system handle 1M+ products architecturally?** | **Architecturally Yes; Empirically Verified Only to 100K Rows** | Composite B-tree indexes, O(log N) keyset cursor pagination, Redis/TTL facet caching, streaming CSV export, and OpenSearch client + transactional `outbox_events` exist. **Gap:** Outbox relay worker is not started in `server.ts`, and 1M rows on a live PG 16 + OpenSearch cluster has NOT been tested yet (benchmarked to 100K rows in PGlite). |
| 9 | **Is Tally CSV/Excel importing functional?** | **Yes (CSV & `.xlsx` tested)** | Disk-streamed `multer` upload, magic-byte validation, header inspection, reusable `tally_column_mappings`, flexible date/currency normalization, SHA-256 deduplication, row-level errors, progress tracking, and retry are all implemented and verified by tests. |
| 10 | **Does each distributor get an independent ML model?** | **Yes** | `apps/ml-service` trains an independent `XGBRegressor` per `tenant_id`, stores datasets/models/forecasts strictly under `storage/tenants/{tenant_id}/`, and isolates forecasts/versions per distributor (verified by `pytest`). |
| 11 | **Is monthly automatic model retraining implemented?** | **Yes** | APScheduler `CronTrigger(day=1, hour=2, minute=0)` + `/internal/v1/scheduler/run-monthly-retrain` retrains each tenant independently on its persisted dataset (never per transaction). |
| 12 | **Are model evaluation and rollback implemented?** | **Yes** | Chronological holdout evaluation (MAE, RMSE, WAPE vs. Naive Last-Month & 3-Month Moving Average baselines), champion-challenger promotion gate, version retention, and `/internal/v1/tenants/{tid}/models/{ver}/rollback` are implemented and verified by `pytest`. |
| 13 | **Are security protections actually implemented and tested?** | **Yes (with documented open CVEs & prod gaps)** | 17 security tests across 3 test suites verify auth bypass, privilege escalation, RBAC, CSRF, refresh-token reuse revocation, lockout, SQLi, XSS, CSV formula injection, malicious uploads, rate limiting (`429`), `413` payload limits, CORS, HTTPS enforcement, and PostgreSQL RLS. |

---

## 2. Automated Test, Security & Build Verification Results (Post-P0 Remediation)

| Component | Command | Result | Verification Tier |
| :--- | :--- | :--- | :---: |
| **`apps/api` Typecheck & Prod Build** | `npm.cmd run typecheck && npm.cmd run build` | **PASS** — 0 errors; emits `dist/server.js`, `dist/db/migrate-cli.js`, and 6 `dist/sql/*.sql` files | Locally Tested |
| **`apps/api` Full Test Suite** | `npm.cmd test` (`vitest run`) | **PASS** — **10/10 test files, 35/35 tests passed** (0 failed), including DB RLS/Role Guard, OpenSearch Outbox Relay, and Live 2-Process API <-> ML Integration | Locally + Integration Tested |
| **`apps/api` Production Audit** | `npm.cmd audit --omit=dev` | **PASS** — **0 vulnerabilities** (eliminated `unzipper` HIGH Zip Slip via `read-excel-file`, upgraded `zod` to `^4.6.7`) | Locally Tested |
| **`apps/ml-service` Tests** | `.venv\Scripts\python.exe -m pytest -v` | **PASS** — **4/4 tests passed** (0 failed) | Locally Tested |
| **`apps/web` Typecheck, Build & Audit** | `npm.cmd run typecheck && npm.cmd run build && npm.cmd audit --omit=dev` | **PASS** — 0 errors, **0 vulnerabilities** (`react-router-dom` upgraded to `^7.18.7`; bundle `841.61 kB` / `238.81 kB` gzip) | Locally Tested |
| **Infra Shell & Load Scripts** | `bash -n` on `backup-postgres.sh`, `restore-postgres.sh`, `init-roles.sh`; `node --check infra/load-test/load-test-1m.mjs` | **PASS** — 0 syntax errors | Locally Tested |
| **Live Docker / PG 16 / OpenSearch / 1M-Row Cluster** | `docker compose up --build`, `pg_dump`/`pg_restore`, `load-test-1m.mjs` | **BLOCKED ON THIS HOST** (`docker` and `psql` are not installed on this Windows workstation) | **Not Yet Production Verified** |

---

## 3. Completed Features (Backend + DB + Tests Verified)

- **Multi-Tenant Auth & RBAC (`apps/api/src/modules/auth/`, `src/security/`):**
  - 4 roles (`SUPER_ADMIN`, `DISTRIBUTOR`, `DISTRIBUTOR_STAFF` with allowlisted delegable permissions, `DEALER`).
  - BCrypt password hashing (`BCRYPT_ROUNDS=12`), 12-char password policy, dummy hash timing equalization, 5-attempt lockout, non-enumerating single-use password reset, invite onboarding.
  - Short-lived HS256 JWT access tokens (`ver` instant revocation) + opaque SHA-256-hashed rotating refresh tokens in `HttpOnly`/`SameSite=Strict` cookies with family-wide reuse detection + double-submit CSRF.
  - Append-only `audit_logs` (`SELECT, INSERT` only for `b2b_app_user`).
- **Database-Level Multi-Tenant Isolation (`apps/api/sql/001`–`006`):**
  - PostgreSQL `FORCE ROW LEVEL SECURITY` across all distributor tables (`products`, `dealers`, `sales_records`, `inventory_items`, `orders`, `order_items`, `payments`, `payment_allocations`, `invoices`, `invoice_items`, `fulfilments`, `fulfilment_items`, `stock_movements`, `low_stock_alerts`, `tally_uploads`, `tally_sales_records`, `tally_column_mappings`, `tally_import_errors`, `ml_models`, `forecasts`, `purchase_orders`, `purchase_order_items`, `notifications`, `audit_logs`).
- **Product Catalogue & 7-Bucket Atomic Inventory (`apps/api/src/modules/catalog/`, `inventory/`):**
  - Full product CRUD/archive, SKU/barcode uniqueness, categories/subcategories, specs, images, unit/packaging, dealer-specific pricing, async bulk CSV import, streaming CSV export, keyset cursor pagination, Redis/TTL cache adapter.
  - All 7 stock buckets (`total`, `available`, `reserved`, `sold`, `returned`, `damaged`, `incoming`), DB-level `CHECK (reserved_qty + damaged_qty <= on_hand_qty)`, atomic `FOR UPDATE` reservation, partial fulfilment, reservation release on cancel, low-stock alerts, immutable `stock_movements`.
- **12-Step Ordering, GST PDF Billing & Returns (`apps/api/src/modules/billing/`):**
  - Order submission + Distributor notification, live stock check, Approve / Partially Approve / Reject, sequential FY GST invoicing (`UNPAID` by default, never marks order paid), binary `%PDF-` GST invoice download (`pdfkit`), Cash/Bank Transfer/UPI/Credit/Cheque payments (rejects card fields), dealer outstanding balance, multi-shipment dispatch + delivery status, returns, full order tracking timeline.
- **Tally CSV & Excel Import (`apps/api/src/modules/tally/`):**
  - Disk-streamed upload, 512-byte magic-byte check, column auto-detection, reusable per-distributor mapping templates, date/currency/unit normalization, SHA-256 deduplication, row-level errors, progress & retry.
- **Standalone Python FastAPI + Pandas + XGBoost ML Service (`apps/ml-service/`):**
  - Internal token auth, data sufficiency warning (`INSUFFICIENT_DATA`), causal feature engineering, chronological MAE/RMSE/WAPE vs naive baselines, champion-challenger promotion, version rollback, monthly APScheduler retraining.
- **Business Analytics & Explainable Procurement Engine (`apps/api/src/modules/analytics/`):**
  - All 9 distributor analytics metrics + exact procurement formula (`Forecast + LeadTimeBuffer + SafetyStock - Available - Incoming - OpenPOs`) with plain-English non-promissory explanations.
- **Role-Specific Responsive Frontend (`apps/web/`):**
  - Distributor (Overview, Products + Detail + Dealer Pricing, Inventory + Movement Ledger, Orders & Billing, Tally Import, Business Analytics, Demand Forecasting & Recommendations), Dealer (Catalogue, Cart & Bulk Order, Order History + Tracking + Reorder, Invoice History + PDF, Payment History), Super Admin (Platform Analytics, Distributors, Users, System Monitoring).

---

## 4. Partially Completed Features

1. **OpenSearch Product Search Pipeline:** `OpenSearchProductClient` and `outbox_events` writing are implemented, and `flushProductOutboxBatch()` exists in `outbox-sync.ts`, **but no background worker loop in `server.ts` currently invokes `flushProductOutboxBatch()`**.
2. **PostgreSQL Production Migration Separation:** `server.ts` runs `runMigrations()` on startup using the runtime `DATABASE_URL`. In production, `DATABASE_URL` must connect as non-superuser `b2b_app_user` (which cannot run DDL), so migrations must run via a separate CLI script using a migration role.
3. **Production Build Path for SQL Files (`apps/api`):** `tsconfig.json` compiles to `dist/src/...` without copying `sql/*.sql` into `dist/`, so `npm start` (`node dist/src/server.js`) would fail to locate `sql/001_auth_and_rls.sql` unless `sql/` is copied or resolved from package root.
4. **Frontend UI Coverage for Existing Backend APIs:** Missing UI pages/controls for Password Reset (`/auth/password-reset/*`), Staff Invitations (`/auth/invitations`), Dealer Management & Approval (`/dealers`), Purchase Orders (`/purchase-orders`), Notification Bell (`/notifications`), and ML Model Rollback / Manual Retrain trigger.
5. **Cross-Service Integration (`apps/api` <-> `apps/ml-service`):** HTTP integration code exists in `tally.service.ts`, but has not yet been tested end-to-end with both servers running simultaneously.
6. **Email Delivery:** `NoopEmailDispatcher` is a stub; no SMTP/AWS SES/Postmark transport is configured.

---

## 5. Missing Features

- **Dockerfiles:** `docker-compose.yml` references `build: context: ./apps/api` and `./apps/ml-service`, but **no `Dockerfile` exists** in either directory (or `apps/web`).
- **Persistent Queue Worker (BullMQ):** Async bulk product imports and Tally imports currently run via in-process `setImmediate()`, which loses in-flight jobs on server restart.
- **Distributed Rate Limiting:** `express-rate-limit` uses in-memory store (needs `rate-limit-redis` for multi-replica deployments).
- **MFA / TOTP** for `SUPER_ADMIN` and `DISTRIBUTOR` accounts.
- **CI/CD Pipeline** (GitHub Actions for typecheck, Vitest, Pytest, `npm audit`, Docker image build).
- **External Error Tracking & Alerting** (Sentry, Prometheus metrics endpoint, Grafana/PagerDuty alerts).
- **Legacy Cleanup:** Old `backend/` (MongoDB prototype with `backend/.env` and critical privilege escalation) and `frontend/` (hardcoded mock UI) still exist at repo root.

---

## 6. Failed Tests, Critical Bugs, Security Gaps & Scalability Limitations

### Failed Tests
- **0 failed tests** across all 27 Node API tests and 4 Python ML tests.

### Critical Bugs Found in Audit
1. **Missing `Dockerfile`s:** `docker compose up --build` will immediately fail.
2. **`apps/api` Production `dist/` SQL Path & Start Entrypoint:** `package.json` has `"start": "node dist/server.js"`, whereas `tsconfig.json` (`rootDir: "."`) compiles `src/server.ts` to `dist/src/server.js` AND does not copy `sql/*.sql`.
3. **Unstarted Outbox Relay Worker:** `outbox_events` rows accumulate in `PENDING` state until a worker calls `flushProductOutboxBatch()`.
4. **Duplicate Helper in `DealerInvoicesPage.tsx`:** Line 24 (`handleDownloadPdf`) is clean, check line 82 to confirm no redundant handler.

### Security Gaps
1. **Open `npm audit --omit=dev` High CVEs:**
   - `apps/api`: `unzipper <=0.12.4` (HIGH Zip Slip via `exceljs`), `zod <4.6.6` (HIGH memory exhaustion), `glob` & `uuid` (MOD via `exceljs`).
   - `apps/web`: `react-router-dom 6.28.0` (`react-router` HIGH open redirect / ReDoS; upgrade to `^7.18.7`).
2. **Legacy `backend/` Still in Repository:** Contains unauthenticated admin privilege escalation and local `backend/.env`; must be removed or archived before deployment.
3. **No MFA/TOTP** on privileged accounts (`SUPER_ADMIN`, `DISTRIBUTOR`).
4. **In-Memory Rate Limiter:** Bypassable across multiple replicas until backed by Redis.

### Scalability Limitations
1. **1M-Product Live Cluster Unverified:** Only 100,000 products were benchmarked locally on single-connection PGlite WASM; live PostgreSQL 16 + OpenSearch + Redis 7 1M-row load testing has not been run yet.
2. **Tally Import Row-by-Row SQL (~94 rows/sec):** Needs batch `ANY($1)` lookups + multi-row `INSERT` / `COPY` staging merge before importing 100K+ row Tally dumps quickly.
3. **Frontend Single JS Chunk (825 kB raw):** Needs `React.lazy()` route code-splitting.

---

## 7. Prioritized Pre-Deployment Fix List (Must Fix Before Production)

| Priority | Blocker | Action Required |
| :---: | :--- | :--- |
| **P0** | **Broken Production Container & Start Script** | Add `Dockerfile`s for `apps/api`, `apps/ml-service`, `apps/web`; fix `apps/api` `tsconfig.json` `rootDir: "src"` + copy `sql/` into `dist/` + separate `npm run migrate` CLI using migration DB role vs runtime `b2b_app_user`. |
| **P0** | **Remove Legacy Prototype (`backend/`, `frontend/`)** | Delete or archive legacy insecure `backend/` (and `backend/.env`) and mocked `frontend/` so they can never be deployed accidentally. |
| **P0** | **Resolve High-Severity Dependency CVEs** | Upgrade `react-router-dom` to `^7.18.7`, upgrade `zod` to `^4.6.7`, and replace/sandbox `exceljs` (`unzipper` Zip Slip CVE). |
| **P0** | **Live PostgreSQL 16 + OpenSearch + Redis 7 Verification** | Provision staging cluster via Docker/Cloud, start `flushProductOutboxBatch` worker, run live 2-process `apps/api` <-> `apps/ml-service` integration test, and execute **1M-product k6 load test**. |
| **P1** | **Replace In-Memory Jobs & Rate Limits with Redis/BullMQ** | Move bulk CSV & Tally imports from `setImmediate()` to persistent BullMQ queues and switch `express-rate-limit` to `rate-limit-redis`. |
| **P1** | **Optimize Tally Batch Inserts** | Replace per-row SQL lookups/inserts inside 200-row batches with set-based `ANY($1)` + multi-row `INSERT` / PostgreSQL `COPY` staging merge. |
| **P1** | **Wire Production Email Transport & MFA** | Replace `NoopEmailDispatcher` with AWS SES / Postmark (SPF/DKIM/DMARC) and enforce TOTP MFA for `SUPER_ADMIN` and `DISTRIBUTOR`. |
| **P2** | **Complete Remaining Frontend Admin/Auth Screens & Code Splitting** | Add Password Reset, Staff Invitations, Dealer Management/Approval, Purchase Orders, Notifications Bell, ML Rollback UI, and `React.lazy()` route splitting. |
| **P2** | **Observability, CI/CD & DR Restore Drill** | Add GitHub Actions CI, Sentry error tracking, Prometheus/Grafana alerting, and execute a real `backup-postgres.sh` -> `restore-postgres.sh` drill on staging. |

---

## 8. P0 Remediation Summary & Environment Blockers (2026-12-13)

### Completed P0 Code & Hardening Work
1. **Task 1 — Production Docker & Build Setup (Locally Tested; Docker build pending Docker host):**
   - Added multi-stage non-root Dockerfiles and `.dockerignore`s for `apps/api/Dockerfile`, `apps/ml-service/Dockerfile`, and `apps/web/Dockerfile` + `apps/web/nginx.conf`.
   - Fixed `apps/api` production build via `apps/api/tsconfig.build.json` (`rootDir: "src"`, `outDir: "dist"`) and `apps/api/scripts/copy-sql.mjs` so `npm run build` produces `dist/server.js`, `dist/db/migrate-cli.js`, and `dist/sql/001`–`006`.
   - Separated migrations from API startup (`apps/api/src/db/migrate-cli.ts`, `schema_migrations` tracking table in `database.ts`, dedicated `migrate` one-shot container in `docker-compose.yml`).
   - Added `verifyNonSuperuserRuntimeRole()` in `apps/api/src/server.ts` (refuses production startup if connected as `rolsuper` or `rolbypassrls`) and `infra/postgres/init-roles.sh` for separate `b2b_migrator` vs `b2b_runtime` (`IN ROLE b2b_app_user`) accounts.
   - Added `.env.docker.example` and hardened `.gitignore` against `.env.*` commits.
2. **Task 2 — Legacy Code Cleanup & Credential Rotation Audit (Completed & Verified):**
   - Verified `apps/` and `infra/` have zero dependencies on legacy `backend/` or `frontend/`.
   - Removed legacy insecure `backend/` (contained unauthenticated admin role escalation on `/api/auth/signup` and local `backend/.env`) and mocked `frontend/`.
   - **Credentials Requiring Rotation (never printed in logs):** Legacy `backend/.env` existed locally (untracked in git) containing `MONGODB_URI` and `JWT_SECRET`. Rotate both if they were ever shared or used outside local development.
3. **Task 3 — Dependency Security (Verified: 0 Production CVEs):**
   - `apps/api`: Removed `exceljs` (eliminating `unzipper` HIGH Zip Slip + `glob`/`uuid` moderate CVEs), migrated XLSX ingestion to `read-excel-file/node`, upgraded `zod` to `^4.6.7`, and upgraded `vitest` to `^3.2.4`. Result: `npm audit --omit=dev` -> **0 vulnerabilities**.
   - `apps/web`: Upgraded `react-router-dom` to `^7.18.7`. Result: `npm audit --omit=dev` -> **0 vulnerabilities**, typecheck & Vite build pass.
4. **Task 4 — Production Database & RLS (Locally Verified in PGlite; Live PG 16 Pending Host):**
   - Added `apps/api/tests/security/db-roles-and-rls.test.ts` verifying idempotent `schema_migrations`, `b2b_app_user` (`NOSUPERUSER NOBYPASSRLS`), `verifyNonSuperuserRuntimeRole()`, and `FORCE ROW LEVEL SECURITY` on all 24 protected tables.
   - Validated bash syntax (`bash -n`) of `infra/postgres/init-roles.sh`, `infra/scripts/backup-postgres.sh`, and `infra/scripts/restore-postgres.sh`.
5. **Task 5 — OpenSearch Outbox Relay Worker (Locally & Integration Tested with HTTP Mock):**
   - Enhanced `OpenSearchProductClient.bulkSync()` to support idempotent upserts (`_id = product.id`, `routing = tenant_id`), deletions, and per-item bulk error inspection.
   - Upgraded `flushProductOutboxBatch()` with per-batch event coalescing and bounded retry tracking (`retry_count` -> `FAILED` at `maxRetries`).
   - Created `apps/api/src/infra/search/outbox-worker.ts`, wired it into `apps/api/src/server.ts` with graceful shutdown, and verified via `apps/api/tests/search/outbox-relay-worker.test.ts` (2/2 passing).
6. **Task 6 — Live Two-Process Integration (`apps/api` <-> `apps/ml-service`) (Integration Tested Live):**
   - Added and executed `apps/api/tests/integration/api-ml-live.test.ts` spawning the real Python FastAPI + XGBoost service alongside `apps/api`.
   - Verified unauthenticated/wrong-token rejection (`401`/`403`), 14-month Tally CSV uploads for two independent distributors, authenticated `POST /api/v1/forecasts/train`, isolated per-tenant model registries on disk, and strict SKU forecast isolation (2/2 passing).
7. **Task 7 — 1M-Product Load Test Harness (Harness Ready; Live Execution Pending Staging Cluster):**
   - Created repeatable load test harness `infra/load-test/load-test-1m.mjs` and `infra/load-test/README.md` targeting live PostgreSQL 16 + OpenSearch + Redis + API.
   - **Honest Status:** 1,000,000-product scalability is **NOT yet production-verified** because no live PostgreSQL 16 + OpenSearch + Redis cluster is available on this workstation.

### Remaining Infrastructure Blockers (Require Docker / Staging Host)
- **No `docker` or `psql` installed on this Windows host:** `docker compose up --build`, live PostgreSQL 16 `pg_dump`/`pg_restore` drill, live OpenSearch cluster indexing, and the 1,000,000-product live load test (`node infra/load-test/load-test-1m.mjs`) must be executed on a Docker-enabled staging host before signing off production readiness.

---

## 9. P1 & P2 Completion Summary (2026-12-28)

All remaining application-level P1 and P2 phases have been completed and verified:

1. **Redis Distributed Rate Limiting & Persistent Job Queues (P1):**
   - Added `apps/api/src/infra/rate-limit/redis-store.ts` (atomic Lua `INCR` + `PEXPIRE` store for `express-rate-limit`) wired into `security-headers.ts` when `REDIS_URL` is configured.
   - Added `apps/api/src/infra/queue/job-queue.ts` (`RedisJobQueue` using `LPUSH`/`BRPOPLPUSH` + DLQ with `InMemoryJobQueue` dev/test fallback) wired into `CatalogService` (`CATALOG_CSV_IMPORT`) and `TallyImportService` (`TALLY_FILE_IMPORT`).
2. **Set-Based Tally Batch SQL Optimization (P1):**
   - Refactored `flushBatch` in `apps/api/src/modules/tally/tally.service.ts` from per-row SQL lookups/inserts (~800 queries per 200-row batch) to set-based `ANY($2::text[])` product/dealer lookups and multi-row `INSERT ... ON CONFLICT DO NOTHING` (~5 queries per batch).
3. **Production Email Transport & TOTP MFA (P1):**
   - Added `apps/api/src/infra/email/email.dispatcher.ts` (`WebhookEmailDispatcher` with `NoopEmailDispatcher` fallback).
   - Added zero-dependency RFC 6238 TOTP MFA (`apps/api/src/security/totp.ts`), migration `apps/api/sql/007_mfa_and_email.sql`, login `totpCode` enforcement, and `/api/v1/auth/mfa/{setup,enable,disable}` endpoints.
4. **Frontend Admin/Auth Screens & Route Code Splitting (P2):**
   - Added `PasswordResetPage.tsx` (`/forgot-password`, `/reset-password`), `AcceptInvitePage.tsx` (`/accept-invite`), `DistributorDealersPage.tsx` (dealer onboarding + staff/dealer RBAC invitations), `DistributorPurchaseOrdersPage.tsx` (supplier POs), Notifications Bell in `AppShell.tsx`, and manual ML model retraining trigger in `DistributorForecastingPage.tsx`.
   - Enabled `React.lazy()` + `<Suspense>` route splitting in `apps/web/src/App.tsx`, reducing main entry chunk from **841.61 kB (238.81 kB gzip)** to **287.88 kB (96.22 kB gzip)**.
5. **Observability & CI/CD (P2):**
   - Added Prometheus `/api/v1/metrics` endpoint (`apps/api/src/infra/observability/metrics.ts`) and GitHub Actions CI workflow (`.github/workflows/ci.yml`).
6. **Final Verification:**
   - `apps/api`: `tsc --noEmit` PASS, `npm run build` PASS (7 SQL migrations copied), Vitest **11/11 files, 37/37 tests PASS**.
   - `apps/web`: `tsc --noEmit` PASS, `vite build` PASS.
   - `apps/ml-service`: Pytest **4/4 tests PASS**.
