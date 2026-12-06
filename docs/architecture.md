# Architecture

Vistara is a modular monolith with an Express API, a local SQLite database, and a React/TypeScript client. On startup, the server initializes the schema and imports the configured JSON file only if its content hash has not been imported before. The import runs in one transaction. Raw source JSON and row order are retained to support review.

The API routes validate date filters, call analytics functions, and return a stable success/error envelope. Parameterized SQL powers filtered aggregates; the alert rules are isolated in `backend/analytics.js`. In development, Vite proxies `/api` to Express. In production, Express serves the Vite build.

The import model uses batches, case-sensitive service identities, source records, and linked quality issues. Indexes cover dates, service ids, date/service pairs, and batch issue lookup.
