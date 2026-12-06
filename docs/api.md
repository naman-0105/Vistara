# API reference

Successful responses have the form `{ "success": true, "data": value }`. Errors use `{ "success": false, "error": { "code": "...", "message": "..." } }`.

Date query parameters use inclusive `YYYY-MM-DD` bounds. Invalid calendar dates or a start date later than the end date return HTTP 400.

- `GET /api/health`: health status, database connectivity, imported record count, and import timestamp.
- `GET /api/dashboard?from=&to=&service=`: weighted KPI calculations, service rows, alert counts, and quality summary.
- `GET /api/services?from=&to=&service=&search=`: recognized service metrics.
- `GET /api/services/:id?from=&to=`: service summary, daily trends, regional breakdown, alerts, and related quality issues.
- `GET /api/trends?from=&to=&service=`: chronological daily request/error/spend totals and average regional p95 observations.
- `GET /api/alerts?from=&to=&service=&severity=`: explainable heuristic signals and comparison evidence.
- `GET /api/data-quality`: import totals and source-linked issue records.
