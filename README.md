# Vistara

Vistara is a service reliability and cost dashboard built around the supplied `service-usage.json`. It reports traffic, weighted error rates, valid spend, regional latency observations, rule-based trend signals, and ingestion quality issues.

## Run locally

Requirements: Node.js 20 or newer and npm.

```bash
npm install
npm run dev
```

Open [http://localhost:5173](http://localhost:5173). The Express API runs on port 4000 and the Vite development server proxies `/api` requests to it. On first start, Vistara initializes `data/vistara.sqlite` and imports the root dataset. A SHA-256 file hash makes repeat imports idempotent. `npm run db:init` creates the schema and `npm run db:seed` safely imports the dataset. Use `npm run build` to create production assets and `npm start` with `NODE_ENV=production` to serve them through Express. Set `PORT`, `DB_PATH`, `DATASET_PATH`, or `CORS_ORIGIN` to override defaults.

## Features

- Overview KPIs and service health with date and service filters.
- Daily traffic, error-rate, spend, and average regional p95 visualizations.
- Service search, details, regional breakdowns, and quality context.
- Explainable alerts comparing the latest three available daily observations with up to seven preceding available daily observations.
- A record-level quality register with source row provenance.

## Architecture

The app is a small modular monolith. JSON ingestion validates and records each source row in SQLite. Repository-style SQL queries feed analytics helpers, then Express serves a consistent JSON API consumed by the React/TypeScript dashboard.

```mermaid
flowchart LR
  JSON[service-usage.json] --> ING[Validated ingestion]
  ING --> DB[(SQLite: batches, services, usage, issues)]
  DB --> ANA[SQL aggregations and deterministic alert rules]
  ANA --> API[Express /api]
  API --> UI[React + TypeScript + Recharts]
```

## Data model and quality choices

- `ingestion_batches` keeps file hash and import metadata; `services` preserves case-sensitive names; `usage_records` retains all records and the serialized source row; `data_quality_issues` links findings to source rows.
- Exact duplicates remain stored and are flagged, but analytical queries exclude duplicate occurrences.
- Missing p95 values remain `NULL` and are omitted from latency averages.
- Negative costs remain in the source record, are flagged, and are excluded from valid spend.
- Names that differ only by capitalization are retained as separate unverified identities; they are not merged or included in recognized-service analytics.
- Date filters are inclusive. Missing dates or regional observations are never filled with zeros.
- Overall error rate is total errors divided by total requests. The latency value is explicitly an average of regional p95 measurements, not an overall p95 percentile.

## Alert methodology

Rules compare the latest three available daily aggregates against the preceding seven available days, and require at least two days in each window. Alerts cover average regional p95 growth over 50%, weighted error-rate growth over 50%, request decline over 40%, and valid spend growth over 50%. Percent changes are omitted if a baseline is missing or zero. These are operational heuristics, not SLOs. With only one month of data and no explicit completeness calendar, “available days” are the observable daily aggregates; incomplete calendar days cannot be independently identified.

## API

All successful responses use `{ "success": true, "data": ... }`; errors use `{ "success": false, "error": { "code", "message" } }`.

| Endpoint | Purpose | Query parameters |
| --- | --- | --- |
| `GET /api/health` | API, SQLite, and import status | — |
| `GET /api/dashboard` | KPIs, service health, alerts, and quality summary | `from`, `to`, `service` |
| `GET /api/services` | Recognized-service metrics | `from`, `to`, `service`, `search` |
| `GET /api/services/:id` | Service metrics, trends, regions, alerts, quality | `from`, `to` |
| `GET /api/trends` | Daily aggregates | `from`, `to`, `service` |
| `GET /api/alerts` | Deterministic trend alerts | `from`, `to`, `service`, `severity` |
| `GET /api/data-quality` | Counts and issue register | — |

## Decisions and limitations

SQLite keeps the assignment self-contained and queryable without an external database service. The backend and frontend run as a modular monolith to keep the ingestion, SQL, and UI responsibilities understandable. SQLite files are local persistent state; deployments with ephemeral filesystems need a persistent volume or managed database. The current alert baseline is intentionally transparent and aggregate-wide; it is not a learned anomaly detector. There is no user authentication or alert acknowledgement workflow.
