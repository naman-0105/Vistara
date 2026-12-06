# Vistara — Service Reliability & Cost Intelligence

Vistara is a full-stack service reliability and cost intelligence dashboard that transforms raw service-usage telemetry into trustworthy operational metrics, trend visualizations, explainable alerts, and record-level data-quality diagnostics.

Built for platform and backend engineering teams, Vistara helps engineers quickly answer:
- Which services are experiencing rising error rates or latency degradation?
- How are request volume and infrastructure spend trending over time?
- Which metrics are backed by complete observations, and where does the underlying source data contain duplicates, missing values, negative costs, or capitalization anomalies?

---

## Product Thinking

Raw telemetry exports rarely arrive clean. Averaging pre-aggregated percentages, filling missing dates with zeros, silently deduplicating or dropping negative-cost rows, or merging case-mismatched service names can distort operational decisions.

Vistara approaches service observability as a **data-integrity-first workflow**:
- **Reliability & Traffic**: Tracks request volume and weighted error rates so high-traffic services are weighted appropriately against low-volume ones.
- **Latency & Cost**: Separates average regional p95 observations from valid spend, ensuring missing latency measurements and negative cost anomalies are never hidden or coerced into zeros.
- **Actionable Signals**: Surfaces per-service and aggregate trend changes with explicit baseline/recent windows and evidence values rather than opaque scores.
- **Auditability**: Retains every source record in SQLite alongside a queryable issue register so engineers can trace any anomaly back to its exact source row.

---

## Key Features

- **Overview Dashboard**: KPI summary cards (total requests, weighted error rate, valid spend, recognized services), single-axis daily trend charts (requests, weighted error rate, valid spend, average regional p95), active alerts summary, sortable service health table, and a data-quality callout.
- **Services Directory**: Searchable, sortable table of recognized services with requests, weighted error rate, average regional p95, valid spend, observed days, and derived health status (`healthy`, `warning`, `critical`, `no_data`).
- **Service Detail Views**: Per-service KPIs (including latest non-null p95 observation and date), daily request and error-rate charts, regional breakdown table, service-scoped trend alerts, and service-specific quality issues.
- **Explainable Alerts**: Deterministic heuristic alerts comparing the latest 3 available daily aggregates against the prior 7 available days, filterable by severity (`critical`, `warning`, `info`) with baseline/recent evidence and exact dates.
- **Data Quality Monitor**: Full-batch ingestion summary, counts for exact duplicates, missing p95 values, negative costs, unverified identities, and an issue register filterable by issue type with source row provenance.
- **Global Filtering & Controls**: Inclusive `from`/`to` date-range filters, service selector, filter reset, topbar refresh, and error retry actions.

---

## Design Approach & UX Decisions

- **Decision-focused hierarchy**: Operational KPIs and active alerts sit at the top of the Overview page, followed by trend charts and the sortable service table.
- **No misleading dual-axis charts**: Requests, error rate, spend, and latency are plotted on separate single-axis charts with explicit units (`%`, `$`, `ms`) so scale differences cannot distort visual interpretation.
- **Honest gap handling**: Charts set `connectNulls={false}` so missing observations (such as days with no valid spend for a service or null p95 measurements) are not interpolated as continuous data.
- **Visible data quality**: Instead of silently discarding bad rows, Vistara surfaces a dedicated Data Quality view and Overview callout linking directly to the issue register.
- **Clean light theme & readable typography**: High-contrast dark ink on subtle neutral surfaces, restrained blue accents, 14–15px table/body text, and responsive layouts down to mobile widths.

---

## Technical Architecture

Vistara is structured as a modular monolith with clear separation between ingestion, storage, analytical SQL/heuristics, REST API, and React UI:

```mermaid
flowchart LR
  JSON["service-usage.json"] --> ING["Ingestion & Validation (backend/db.js)"]
  ING --> DB[("SQLite: batches, services, usage_records, data_quality_issues")]
  DB --> ANA["Analytics & Alert Rules (backend/analytics.js)"]
  ANA --> API["Express REST API (backend/server.js)"]
  API --> UI["React + TypeScript + Recharts (frontend/src)"]
```

- **Ingestion & Validation (`backend/db.js`)**: Computes a SHA-256 hash of the source JSON for idempotent imports, validates dates/numbers/counts, detects exact duplicates, resolves canonical vs. ambiguous capitalization variants, and stores every raw row alongside `data_quality_issues`.
- **Database (`SQLite` via `better-sqlite3`)**: Stores `ingestion_batches`, `services`, `usage_records`, and `data_quality_issues` with indexes on `date`, `service_id`, `(date, service_id)`, and `batch_id`.
- **Analytics Layer (`backend/analytics.js`)**: Parameterized SQL aggregations for KPIs, services, daily trends, and data-quality counts, plus deterministic 3-day vs. 7-day alert evaluation.
- **API Layer (`backend/server.js`)**: Express routes returning a consistent `{ success: true, data }` / `{ success: false, error: { code, message } }` envelope, plus static asset serving in production.
- **Frontend (`frontend/src/App.tsx`)**: React + TypeScript SPA using React Router for navigation, custom hooks for data fetching/retry, and Recharts for visualization.

---

## Important Engineering Decisions & Trade-offs

| Decision | Trade-off | Why It Fits This Scope |
| --- | --- | --- |
| **Modular monolith** | Single deployable unit rather than independent services | Keeps ingestion, SQL analytics, API, and UI cohesive and easy to reason about without distributed-system overhead. |
| **SQLite (`better-sqlite3`)** | Local file-based state; not suited for multi-writer horizontal scaling | Zero external DB setup; fast synchronous queries and transactional imports make the app self-contained. |
| **Backend-computed analytics** | Couples UI views to API query parameters | Single source of truth for KPIs, weighted rates, and alert math; prevents client/server drift. |
| **Deterministic alert rules** | Fixed percentage thresholds rather than adaptive ML | Fully explainable evidence (baseline dates, recent dates, exact values) that engineers can audit immediately. |
| **Preserve raw data on ingest** | Requires `is_duplicate` / `is_verified` filters in queries | Enables full auditability and source-row provenance without mutating or losing input records. |

---

## Data Integrity & Analytics Methodology

- **Exact duplicates**: Identified via SHA-256 hash of canonical record fields. Retained in `usage_records` with `is_duplicate = 1`, flagged in `data_quality_issues`, and excluded (`is_duplicate = 0`) from all analytical queries.
- **Missing latency (`p95_ms = null`)**: Stored as SQL `NULL` and omitted from `AVG(p95_ms)` rather than coerced to `0`.
- **Negative costs (`cost_usd < 0`)**: Preserved in `usage_records`, flagged as `negative_cost`, and excluded from valid spend (`SUM(CASE WHEN u.cost_usd >= 0 THEN u.cost_usd ...)`).
- **Suspicious service identities**: Service names differing only by capitalization (e.g., `payments-api` vs. `Payments-API`) are never merged. The dominant spelling remains verified (`is_verified = 1`), while minority variant(s) are marked `is_verified = 0`, flagged as `ambiguous_service_identity`, and excluded from recognized-service analytics.
- **Missing service/date observations**: Never backfilled with zeros.
- **Weighted error rate**: Computed from aggregated totals rather than averaging daily percentages:
  $$\text{Weighted Error Rate (\%)} = \frac{\sum \text{errors}}{\sum \text{requests}} \times 100$$
- **Average regional p95**: Explicitly labeled as an average of observed regional p95 measurements (`AVG(u.p95_ms)`), not a mathematically pooled global p95 percentile.

---

## Alert Methodology

Alerts in `backend/analytics.js` evaluate each recognized service (and the overall aggregate) by comparing the **latest 3 available daily aggregates** against the **preceding 7 available daily aggregates** (`slice(-3)` vs. `slice(-10, -3)`). Both windows must contain at least `minDays = 2` valid non-null observations for a given metric before a comparison is made.

| Alert Type | Metric | Trigger Condition | Severity |
| --- | --- | --- | --- |
| `latency_increase` | Average regional p95 | > +50% (`> +100%` for critical) | `warning` / `critical` |
| `error_rate_increase` | Weighted error rate | > +50% | `warning` |
| `traffic_decline` | Daily requests | < -40% | `info` |
| `cost_increase` | Daily valid spend | > +50% | `warning` |

These alerts are **operational heuristics**, not formal SLO/SLA breaches. Percent changes are omitted when a baseline is missing or zero. Each alert includes its baseline value, recent value, percentage change, units, and the exact dates used in both windows.

---

## Technology Stack

| Layer | Technologies |
| --- | --- |
| **Frontend** | React 18, TypeScript, React Router, Lucide React, CSS |
| **Visualization** | Recharts |
| **Backend** | Node.js (22.x), Express, CORS |
| **Database** | SQLite (`better-sqlite3`) |
| **Build & Dev** | Vite, `tsc`, `concurrently` |
| **Testing** | Node.js built-in test runner (`node:test`, `node:assert/strict`) |

---

## Getting Started

### Prerequisites
- **Node.js 22.x** (20+ supported; `package.json` specifies `22.x` for native `better-sqlite3` compatibility)
- **npm**

### Local Development
```bash
git clone <repository-url>
cd Vistara
npm install
npm run dev
```

- Vite dev server runs on `http://localhost:5173` and proxies `/api` requests to the Express API on port `4000`.
- On first startup, the backend initializes `data/vistara.sqlite` and imports `service-usage.json` idempotently.

### Available Scripts
| Script | Purpose |
| --- | --- |
| `npm run dev` | Run Express API (`--watch`) and Vite client concurrently |
| `npm run build` | Type-check (`tsc -b`) and build production frontend into `dist/` |
| `npm start` | Start Express server (`node backend/server.js`) |
| `npm test` | Run backend analytics and data-quality tests |
| `npm run db:init` | Initialize SQLite schema |
| `npm run db:seed` | Import `service-usage.json` into SQLite |

### Environment Variables
- `PORT`: API server port (default: `4000`)
- `DB_PATH`: SQLite database file path (default: `data/vistara.sqlite`)
- `DATASET_PATH`: Source JSON dataset path (default: `service-usage.json`)
- `CORS_ORIGIN`: Allowed CORS origin for separate frontend hosting (default: `false`)
- `NODE_ENV`: Set to `production` to serve `dist/` static assets through Express
- `VITE_API_URL`: Optional frontend build-time API base URL (e.g. `https://your-backend.onrender.com`) when hosting the frontend separately from the Express server

---

## Testing

Run the backend test suite:
```bash
npm test
```
(`node --test backend/analytics.test.js`)

The test suite validates calculations directly against `service-usage.json`, covering:
- Aggregate KPI totals (requests, errors, weighted error rate, valid spend, average regional p95, recognized service count).
- Data-quality counts (exact duplicates, missing p95, negative cost, unverified identities).
- All 8 recognized services including `payments-api` (30 unique records) while keeping `Payments-API` unmerged and unverified.
- Daily valid spend aggregation (confirming negative-cost records only exclude the invalid record, not the entire date, and daily spend sums match KPI spend).
- Service-level latency tracking (`latestLatency` vs. `avgRegionalP95`) and missing-day counts.
- Alert generation (`search` latency and error-rate spikes) and insufficient-window suppression.
- Date filter validation errors.

---

## API Overview

All responses use `{ "success": true, "data": ... }` on success or `{ "success": false, "error": { "code", "message" } }` on error.

| Endpoint | Purpose | Query Parameters |
| --- | --- | --- |
| `GET /api/health` | API, SQLite, and import status | — |
| `GET /api/dashboard` | KPIs, service health, alert summary, quality summary | `from`, `to`, `service` |
| `GET /api/services` | Recognized service metrics | `from`, `to`, `service`, `search` |
| `GET /api/services/:id` | Service summary, daily trends, regions, alerts, quality | `from`, `to` |
| `GET /api/trends` | Daily request, error, spend, and latency aggregates | `from`, `to`, `service` |
| `GET /api/alerts` | Deterministic trend alerts with evidence | `from`, `to`, `service`, `severity` |
| `GET /api/data-quality` | Batch counts and source-linked issue register | — |

---

## Project Structure

```text
Vistara/
├── backend/
│   ├── analytics.js        # SQL aggregations and deterministic alert rules
│   ├── analytics.test.js   # Node test suite verifying metrics against JSON
│   ├── cli.js              # Schema init and dataset seed CLI
│   ├── config.js           # Environment and path configuration
│   ├── db.js               # SQLite schema, ingestion, and quality checks
│   └── server.js           # Express API and production static serving
├── frontend/
│   └── src/
│       ├── api.ts          # Typed fetch wrapper
│       ├── App.tsx         # Routes, pages, filters, charts, and tables
│       ├── main.tsx        # React entry point
│       ├── styles.css      # Light-theme styling and responsive layout
│       └── types.ts        # Shared TypeScript types
├── docs/                   # API, architecture, and data-quality notes
├── service-usage.json      # Source telemetry dataset
├── package.json
└── vite.config.ts
```

---

## Future Improvements

- **Configurable alert thresholds & lifecycle**: Allow per-service thresholds and alert acknowledgement/resolution states.
- **Historical alert tracking**: Persist triggered alerts over time rather than computing them solely on-demand.
- **PostgreSQL support**: Swap SQLite for a managed relational database to support larger datasets and concurrent writes.
- **Additional observability metrics**: Add p50/p99 latency distributions and per-endpoint breakdowns when available in telemetry.
