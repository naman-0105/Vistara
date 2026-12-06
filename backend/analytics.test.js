import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { openDatabase, seed } from "./db.js";
import {
  dashboardData,
  filtersFromQuery,
  getAlerts,
  qualityData,
  serviceRows,
  trendRows,
} from "./analytics.js";
import { config } from "./config.js";

const db = openDatabase();
seed(db);

const rawRows = JSON.parse(fs.readFileSync(config.dataset, "utf8"));

// Helper to deduplicate rawRows and keep only canonical recognized services
// (when multiple spellings differ only by case, the dominant spelling is canonical).
function getUniqueRecognizedRows() {
  const seen = new Set();
  const unique = [];
  for (const r of rawRows) {
    const key = JSON.stringify([
      r.date ?? null,
      r.service ?? null,
      r.region ?? null,
      r.requests ?? null,
      r.errors ?? null,
      r.p95_ms ?? null,
      r.cost_usd ?? null,
    ]);
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(r);
    }
  }
  const countsByLower = new Map();
  for (const r of unique) {
    if (typeof r.service === "string") {
      const k = r.service.toLowerCase();
      if (!countsByLower.has(k)) countsByLower.set(k, new Map());
      countsByLower.get(k).set(r.service, (countsByLower.get(k).get(r.service) || 0) + 1);
    }
  }
  const canonical = new Set();
  for (const variants of countsByLower.values()) {
    const [top] = [...variants.entries()].sort((a, b) => b[1] - a[1]);
    canonical.add(top[0]);
  }
  return unique.filter((r) => canonical.has(r.service));
}

test("KPI calculations match service-usage.json across all 8 recognized services", () => {
  const recognized = getUniqueRecognizedRows();
  const expectedRequests = recognized.reduce((s, r) => s + r.requests, 0);
  const expectedErrors = recognized.reduce((s, r) => s + r.errors, 0);
  const expectedSpend = recognized
    .filter((r) => r.cost_usd >= 0)
    .reduce((s, r) => s + r.cost_usd, 0);
  const p95Values = recognized
    .map((r) => r.p95_ms)
    .filter((v) => v != null);
  const expectedAvgP95 =
    p95Values.reduce((s, v) => s + v, 0) / p95Values.length;

  const dash = dashboardData(db, filtersFromQuery({}));
  assert.equal(dash.kpis.requests, expectedRequests);
  assert.equal(dash.kpis.errors, expectedErrors);
  assert.ok(
    Math.abs(dash.kpis.errorRate - (expectedErrors / expectedRequests) * 100) <
      1e-9,
  );
  assert.ok(Math.abs(dash.kpis.spend - expectedSpend) < 1e-6);
  assert.ok(Math.abs(dash.kpis.avgRegionalP95 - expectedAvgP95) < 1e-9);
  assert.equal(dash.kpis.services, 8);
  assert.equal(dash.kpis.latencyObservations, p95Values.length);
  assert.equal(dash.dataQuality.issues, 5);
});

test("Data quality counts match dataset anomalies", () => {
  const q = qualityData(db);
  assert.equal(q.imported, 241);
  assert.equal(q.uniqueRecords, 240);
  assert.equal(q.duplicates, 1);
  assert.equal(q.missingLatency, 2);
  assert.equal(q.invalidCost, 1);
  assert.equal(q.unrecognized, 1);
  assert.equal(q.otherIssues, 0);
  assert.equal(q.issues.length, 5);
});

test("All 8 recognized services including payments-api are returned while Payments-API remains unmerged", () => {
  const rows = serviceRows(db, filtersFromQuery({}));
  assert.equal(rows.length, 8);

  const names = rows.map((r) => r.name);
  for (const expected of [
    "auth-api",
    "payments-api",
    "search",
    "notifications",
    "reports",
    "media-resize",
    "web-gateway",
    "ledger",
  ]) {
    assert.ok(names.includes(expected), `Missing recognized service: ${expected}`);
  }
  assert.ok(!names.includes("Payments-API"), "Payments-API must remain unrecognized");

  const payments = rows.find((r) => r.name === "payments-api");
  assert.ok(payments);
  assert.equal(payments.observedDays, 30);
  assert.equal(payments.requests, 2450938);
  assert.equal(payments.errors, 10091);
  assert.ok(Math.abs(payments.spend - 2427.94) < 1e-6);
  assert.equal(payments.latencyObservations, 30);
});

test("Service rows track missing observations and actual latest latency", () => {
  const rows = serviceRows(db, filtersFromQuery({}));
  const webGateway = rows.find((s) => s.name === "web-gateway");
  assert.ok(webGateway);
  assert.equal(webGateway.observedDays, 29);
  assert.equal(webGateway.latestDate, "2026-10-30");
  assert.equal(webGateway.latestLatency, 49);
  assert.equal(webGateway.latestLatencyDate, "2026-10-30");

  const search = rows.find((s) => s.name === "search");
  assert.ok(search);
  assert.equal(search.latestLatency, 1389);
  assert.equal(search.latestLatencyDate, "2026-10-30");
});

test("Alerts surface search latency and error rate spikes and require sufficient days", () => {
  const alerts = getAlerts(db, filtersFromQuery({}));
  assert.equal(alerts.length, 2);
  assert.deepEqual(
    alerts.map((a) => a.id),
    ["latency_increase-search", "error_rate_increase-search"],
  );
  assert.ok(alerts[0].percentageChange > 75);
  assert.ok(alerts[1].percentageChange > 75);

  const tooShort = getAlerts(
    db,
    filtersFromQuery({ from: "2026-10-28", to: "2026-10-30" }),
  );
  assert.equal(tooShort.length, 0);
});

test("Date filter validation rejects invalid ranges", () => {
  assert.throws(
    () => filtersFromQuery({ from: "2026-10-20", to: "2026-10-10" }),
    /VALIDATION_ERROR|not after/,
  );
  assert.throws(() => filtersFromQuery({ from: "2026-02-30" }));
});

test("October 9 daily valid spend excludes only negative-cost and unverified records, matching KPI spend", () => {
  const f = filtersFromQuery({});
  const trends = trendRows(db, f);
  const oct9 = trends.find((t) => t.date === "2026-10-09");
  assert.ok(oct9, "2026-10-09 trend row must exist");
  // Seven recognized positive records on 2026-10-09:
  // auth-api (37.01) + payments-api (95.26) + notifications (37.01) +
  // reports (57.17) + media-resize (70.78) + web-gateway (165.87) + ledger (62.47) = 525.57
  // (excludes search -130.28)
  assert.ok(Math.abs(oct9.spend - 525.57) < 1e-6);

  // When filtering specifically to search, 2026-10-09 has only -130.28, so spend is null
  const searchOct9 = trendRows(
    db,
    filtersFromQuery({ service: "search" }),
  ).find((t) => t.date === "2026-10-09");
  assert.ok(searchOct9);
  assert.equal(searchOct9.spend, null);

  // Daily valid spend sum across all days must equal KPI total spend
  const dash = dashboardData(db, f);
  const sumDailySpend = trends.reduce((s, t) => s + (t.spend ?? 0), 0);
  assert.ok(Math.abs(sumDailySpend - dash.kpis.spend) < 1e-6);
});
