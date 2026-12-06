import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import Database from "better-sqlite3";
import { config } from "./config.js";

export function openDatabase(file = config.database) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new Database(file);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  db.exec(`
    CREATE TABLE IF NOT EXISTS ingestion_batches (id INTEGER PRIMARY KEY, source_file TEXT NOT NULL, file_hash TEXT NOT NULL UNIQUE, imported_at TEXT NOT NULL, record_count INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS services (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, display_name TEXT NOT NULL, is_verified INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS usage_records (id INTEGER PRIMARY KEY, batch_id INTEGER NOT NULL REFERENCES ingestion_batches(id), source_index INTEGER NOT NULL, service_id INTEGER REFERENCES services(id), raw_service_name TEXT, date TEXT, region TEXT, requests REAL, errors REAL, p95_ms REAL, cost_usd REAL, raw_record_json TEXT NOT NULL, record_hash TEXT NOT NULL, is_duplicate INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS data_quality_issues (id INTEGER PRIMARY KEY, usage_record_id INTEGER REFERENCES usage_records(id), batch_id INTEGER NOT NULL REFERENCES ingestion_batches(id), issue_type TEXT NOT NULL, severity TEXT NOT NULL, description TEXT NOT NULL, created_at TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS idx_usage_date ON usage_records(date);
    CREATE INDEX IF NOT EXISTS idx_usage_service ON usage_records(service_id);
    CREATE INDEX IF NOT EXISTS idx_usage_date_service ON usage_records(date, service_id);
    CREATE INDEX IF NOT EXISTS idx_quality_batch ON data_quality_issues(batch_id);
  `);
  return db;
}

const hash = (value) => crypto.createHash("sha256").update(value).digest("hex");

const canonical = (record) =>
  JSON.stringify(
    [
      "date",
      "service",
      "region",
      "requests",
      "errors",
      "p95_ms",
      "cost_usd",
    ].map((key) => record?.[key] ?? null),
  );

const validDate = (value) =>
  typeof value === "string" &&
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) &&
  new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
const numeric = (value) => typeof value === "number" && Number.isFinite(value);

export function importDataset(db, file = config.dataset) {
  const raw = fs.readFileSync(file);
  const fileHash = hash(raw);
  const existing = db
    .prepare(
      "SELECT id, record_count FROM ingestion_batches WHERE file_hash = ?",
    )
    .get(fileHash);
  if (existing) {
    markAmbiguousServiceIdentities(db, existing.id);
    return {
      imported: false,
      batchId: existing.id,
      recordCount: existing.record_count,
    };
  }

  const input = JSON.parse(raw.toString("utf8"));

  if (!Array.isArray(input))
    throw new Error(
      "Dataset must contain a JSON array of service usage records.",
    );

  const transaction = db.transaction(() => {
    const now = new Date().toISOString();
    const batchId = Number(
      db
        .prepare(
          "INSERT INTO ingestion_batches(source_file,file_hash,imported_at,record_count) VALUES (?,?,?,?)",
        )
        .run(path.basename(file), fileHash, now, input.length).lastInsertRowid,
    );

    const insertService = db.prepare(
      "INSERT OR IGNORE INTO services(name,display_name,is_verified,created_at) VALUES (?,?,?,?)",
    );

    const getService = db.prepare("SELECT id FROM services WHERE name = ?");

    const insertRecord = db.prepare(
      "INSERT INTO usage_records(batch_id,source_index,service_id,raw_service_name,date,region,requests,errors,p95_ms,cost_usd,raw_record_json,record_hash,is_duplicate,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
    );

    const insertIssue = db.prepare(
      "INSERT INTO data_quality_issues(usage_record_id,batch_id,issue_type,severity,description,created_at) VALUES (?,?,?,?,?,?)",
    );

    const seen = new Set();

    for (const row of input) {
      const recordHash = hash(canonical(row));
      const duplicate = seen.has(recordHash);
      seen.add(recordHash);
      const serviceName = typeof row?.service === "string" ? row.service : null;

      if (serviceName) insertService.run(serviceName, serviceName, 1, now);

      const serviceId = serviceName
        ? (getService.get(serviceName)?.id ?? null)
        : null;

      const usable = row && typeof row === "object" && !Array.isArray(row);
      const date = validDate(row?.date) ? row.date : null;
      const region =
        typeof row?.region === "string" && row.region.trim()
          ? row.region
          : null;
      const requests =
        numeric(row?.requests) && row.requests >= 0 ? row.requests : null;
      const errors =
        numeric(row?.errors) && row.errors >= 0 ? row.errors : null;
      const p95 =
        row?.p95_ms == null
          ? null
          : numeric(row.p95_ms) && row.p95_ms >= 0
            ? row.p95_ms
            : null;
      const cost = numeric(row?.cost_usd) ? row.cost_usd : null;
      const sourceIndex = db
        .prepare("SELECT COUNT(*) n FROM usage_records WHERE batch_id=?")
        .get(batchId).n;
      const recordId = Number(
        insertRecord.run(
          batchId,
          sourceIndex,
          serviceId,
          serviceName,
          date,
          region,
          requests,
          errors,
          p95,
          cost,
          JSON.stringify(row),
          recordHash,
          duplicate ? 1 : 0,
          now,
        ).lastInsertRowid,
      );
      const issue = (type, severity, description) =>
        insertIssue.run(recordId, batchId, type, severity, description, now);

      if (!usable)
        issue(
          "invalid_record",
          "critical",
          "Source item is not a JSON object.",
        );

      if (!date)
        issue(
          "invalid_date",
          "critical",
          "Date is missing or is not a valid YYYY-MM-DD calendar date.",
        );

      if (!serviceName)
        issue(
          "missing_service",
          "critical",
          "Service name is missing; this record cannot be attributed.",
        );

      if (!region)
        issue("missing_region", "warning", "Region is missing or blank.");

      if (requests == null || errors == null || row?.errors > row?.requests)
        issue(
          "invalid_counts",
          "critical",
          "Requests and errors must be finite nonnegative numbers, with errors no greater than requests.",
        );

      if (row?.p95_ms == null)
        issue(
          "missing_latency",
          "info",
          "No regional p95 latency observation was supplied.",
        );
      else if (p95 == null)
        issue(
          "invalid_latency",
          "warning",
          "Latency must be a finite nonnegative number.",
        );

      if (cost == null)
        issue(
          "invalid_cost",
          "warning",
          "Cost is missing or is not a finite number.",
        );
      else if (cost < 0)
        issue(
          "negative_cost",
          "warning",
          `Negative cost (${cost}) is preserved and excluded from valid spend.`,
        );

      if (duplicate)
        issue(
          "exact_duplicate",
          "warning",
          "Exact duplicate of an earlier source record; retained for audit and excluded from analytics.",
        );
    }
    markAmbiguousServiceIdentities(db, batchId);
    return { imported: true, batchId, recordCount: input.length };
  });
  return transaction();
}

// When multiple service spellings differ only by capitalization, keep the
// dominant spelling verified and flag only the minority variant(s) as unverified.
function markAmbiguousServiceIdentities(db, batchId) {
  const ambiguous = db
    .prepare(
      `SELECT lower(name) identity FROM services GROUP BY lower(name) HAVING COUNT(*) > 1`,
    )
    .all();

  for (const { identity } of ambiguous) {
    const candidates = db
      .prepare(
        `SELECT s.id, s.name, COUNT(CASE WHEN u.is_duplicate = 0 THEN 1 END) AS unique_count
         FROM services s
         LEFT JOIN usage_records u ON u.service_id = s.id
         WHERE lower(s.name) = ?
         GROUP BY s.id
         ORDER BY unique_count DESC, (s.name = lower(s.name)) DESC, s.id ASC`,
      )
      .all(identity);

    const canonicalService = candidates[0];
    if (!canonicalService) continue;

    db.prepare("UPDATE services SET is_verified = 1 WHERE id = ?").run(
      canonicalService.id,
    );
    db.prepare(
      "UPDATE services SET is_verified = 0 WHERE lower(name) = ? AND id != ?",
    ).run(identity, canonicalService.id);

    // Remove any stale ambiguity flags on the canonical service and flag only variants.
    db.prepare(
      `DELETE FROM data_quality_issues
       WHERE issue_type = 'ambiguous_service_identity'
         AND usage_record_id IN (SELECT id FROM usage_records WHERE service_id = ?)`,
    ).run(canonicalService.id);

    db.prepare(
      `INSERT INTO data_quality_issues(usage_record_id,batch_id,issue_type,severity,description,created_at)
      SELECT u.id, u.batch_id, 'ambiguous_service_identity', 'warning',
        'Service spelling “' || u.raw_service_name || '” differs only by capitalization from “' || ? || '” and is left unmerged.', datetime('now')
      FROM usage_records u JOIN services s ON s.id=u.service_id
      WHERE u.batch_id=? AND lower(s.name)=? AND s.id != ? AND NOT EXISTS (
        SELECT 1 FROM data_quality_issues q WHERE q.usage_record_id=u.id AND q.issue_type='ambiguous_service_identity'
      )`,
    ).run(canonicalService.name, batchId, identity, canonicalService.id);
  }
}

export function seed(db, file = config.dataset) {
  return importDataset(db, file);
}
