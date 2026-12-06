export const ALERT_THRESHOLDS = Object.freeze({
  latencyWarning: 0.5,
  latencyCritical: 1,
  errorWarning: 0.5,
  trafficDrop: 0.4,
  costWarning: 0.5,
  minDays: 2,
});

export function filtersFromQuery(query, recognizedOnly = true) {
  const { from, to, service } = query;
  const datePattern = /^\d{4}-\d{2}-\d{2}$/;
  const valid = (value) =>
    !value ||
    (datePattern.test(value) &&
      !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) &&
      new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value);

  if (!valid(from) || !valid(to) || (from && to && from > to))
    throw Object.assign(
      new Error("Provide valid dates and ensure “from” is not after “to”."),
      { status: 400, code: "VALIDATION_ERROR" },
    );

  return {
    from: from || null,
    to: to || null,
    service: service || null,
    recognizedOnly,
  };
}

const where = (f, alias = "u") => {
  const parts = [`${alias}.is_duplicate = 0`];
  const args = [];

  if (f.from) {
    parts.push(`${alias}.date >= ?`);
    args.push(f.from);
  }

  if (f.to) {
    parts.push(`${alias}.date <= ?`);
    args.push(f.to);
  }

  if (f.service) {
    parts.push("s.name = ?");
    args.push(f.service);
  }

  if (f.recognizedOnly) parts.push("s.is_verified = 1");
  return { sql: parts.join(" AND "), args };
};

const pct = (errors, requests) => (requests ? (errors / requests) * 100 : null);

export function dashboardData(db, f) {
  const clause = where(f);
  const total = db
    .prepare(
      `SELECT COUNT(*) rows, COUNT(DISTINCT u.date) days, COALESCE(SUM(u.requests),0) requests, COALESCE(SUM(u.errors),0) errors, COALESCE(SUM(CASE WHEN u.cost_usd >= 0 THEN u.cost_usd ELSE 0 END),0) spend, AVG(u.p95_ms) avgRegionalP95, COUNT(u.p95_ms) latencyObservations, SUM(CASE WHEN u.cost_usd < 0 THEN 1 ELSE 0 END) invalidCost, COUNT(DISTINCT u.service_id) services FROM usage_records u LEFT JOIN services s ON s.id=u.service_id WHERE ${clause.sql}`,
    )
    .get(...clause.args);

  const services = serviceRows(db, f);

  // Include duplicate-flagged records in quality counts so exact_duplicate issues are counted.
  const issueParts = ["1=1"];
  const issueArgs = [];
  if (f.from) {
    issueParts.push("u.date >= ?");
    issueArgs.push(f.from);
  }
  if (f.to) {
    issueParts.push("u.date <= ?");
    issueArgs.push(f.to);
  }
  if (f.service) {
    issueParts.push("u.raw_service_name = ?");
    issueArgs.push(f.service);
  }
  const issues = db
    .prepare(
      `SELECT issue_type type, severity, COUNT(*) count FROM data_quality_issues q JOIN usage_records u ON u.id=q.usage_record_id WHERE ${issueParts.join(" AND ")} GROUP BY issue_type,severity`,
    )
    .all(...issueArgs);

  const allAlerts = alertRows(db, f);
  return {
    kpis: {
      requests: total.requests,
      errors: total.errors,
      errorRate: pct(total.errors, total.requests),
      spend: total.spend,
      avgRegionalP95: total.avgRegionalP95,
      services: services.length,
      latencyObservations: total.latencyObservations,
    },
    dataQuality: {
      issues: issues.reduce((sum, x) => sum + x.count, 0),
      breakdown: issues,
    },
    alertSummary: {
      total: allAlerts.length,
      critical: allAlerts.filter((a) => a.severity === "critical").length,
      warning: allAlerts.filter((a) => a.severity === "warning").length,
    },
    services,
  };
}

export function serviceRows(db, f, search = "") {
  const c = where(f);
  const conditions = ["s.is_verified=1"];
  const filterArgs = [];

  if (f.service) {
    conditions.push("s.name=?");
    filterArgs.push(f.service);
  }

  if (search) {
    conditions.push("s.name LIKE ?");
    filterArgs.push(`%${search}%`);
  }

  const dateFilter = [
    f.from ? "u2.date >= ?" : null,
    f.to ? "u2.date <= ?" : null,
  ]
    .filter(Boolean)
    .join(" AND ");
  const dateArgs = [f.from, f.to].filter(Boolean);
  const latestWhere = `u2.service_id=s.id AND u2.is_duplicate=0 AND u2.p95_ms IS NOT NULL${dateFilter ? ` AND ${dateFilter}` : ""}`;

  const rows = db
    .prepare(
      `SELECT s.id,s.name,s.display_name, SUM(u.requests) requests, SUM(u.errors) errors, SUM(CASE WHEN u.cost_usd>=0 THEN u.cost_usd ELSE 0 END) spend, AVG(u.p95_ms) avgRegionalP95, (SELECT u2.p95_ms FROM usage_records u2 WHERE ${latestWhere} ORDER BY u2.date DESC, u2.id DESC LIMIT 1) latestLatency, (SELECT u2.date FROM usage_records u2 WHERE ${latestWhere} ORDER BY u2.date DESC, u2.id DESC LIMIT 1) latestLatencyDate, COUNT(u.p95_ms) latencyObservations, SUM(CASE WHEN u.p95_ms IS NULL THEN 1 ELSE 0 END) missingLatency, COUNT(DISTINCT u.date) observedDays, MAX(u.date) latestDate FROM services s LEFT JOIN usage_records u ON u.service_id=s.id AND ${c.sql} WHERE ${conditions.join(" AND ")} GROUP BY s.id ORDER BY requests DESC`,
    )
    .all(...dateArgs, ...dateArgs, ...c.args, ...filterArgs);

  return rows.map((r) => {
    const errorRate = pct(r.errors || 0, r.requests || 0);
    return {
      ...r,
      errorRate,
      requests: r.requests || 0,
      errors: r.errors || 0,
      spend: r.spend || 0,
      health:
        r.observedDays === 0
          ? "no_data"
          : (errorRate ?? 0) > 2 || (r.avgRegionalP95 ?? 0) > 1000
            ? "critical"
            : (errorRate ?? 0) > 1 || (r.avgRegionalP95 ?? 0) > 500
              ? "warning"
              : "healthy",
    };
  });
}

export function trendRows(db, f) {
  const c = where(f);
  return db
    .prepare(
      `SELECT u.date, SUM(u.requests) requests, SUM(u.errors) errors, CASE WHEN SUM(u.requests)>0 THEN 100.0*SUM(u.errors)/SUM(u.requests) ELSE NULL END errorRate, AVG(u.p95_ms) avgRegionalP95, SUM(CASE WHEN u.cost_usd>=0 THEN u.cost_usd END) spend, COUNT(u.p95_ms) latencyObservations FROM usage_records u LEFT JOIN services s ON s.id=u.service_id WHERE ${c.sql} GROUP BY u.date ORDER BY u.date`,
    )
    .all(...c.args);
}

// Evaluate 3-day vs prior 7-day trend alerts for a single daily trend series.
function evaluateTrendAlerts(trends, scope) {
  const last = trends.slice(-3);
  const baseline = trends.slice(-10, -3);

  if (
    last.length < ALERT_THRESHOLDS.minDays ||
    baseline.length < ALERT_THRESHOLDS.minDays
  )
    return [];

  const average = (arr, key) => {
    const a = arr.map((x) => x[key]).filter(Number.isFinite);
    return a.length >= ALERT_THRESHOLDS.minDays
      ? a.reduce((s, x) => s + x, 0) / a.length
      : null;
  };

  // Weighted error rate over a window: sum(errors) / sum(requests) * 100.
  const weightedErrorRate = (arr) => {
    const withTraffic = arr.filter(
      (x) => Number.isFinite(x.requests) && x.requests > 0,
    );
    if (withTraffic.length < ALERT_THRESHOLDS.minDays) return null;
    const totalReq = withTraffic.reduce((s, x) => s + x.requests, 0);
    const totalErr = withTraffic.reduce(
      (s, x) => s + (Number.isFinite(x.errors) ? x.errors : 0),
      0,
    );
    return totalReq > 0 ? (totalErr / totalReq) * 100 : null;
  };

  const recent = {
    requests: average(last, "requests"),
    errorRate: weightedErrorRate(last),
    avgRegionalP95: average(last, "avgRegionalP95"),
    spend: average(last, "spend"),
  };

  const base = {
    requests: average(baseline, "requests"),
    errorRate: weightedErrorRate(baseline),
    avgRegionalP95: average(baseline, "avgRegionalP95"),
    spend: average(baseline, "spend"),
  };

  const out = [];
  const change = (a, b) =>
    a == null || b == null || b === 0 ? null : (a - b) / b;

  for (const [metric, type, threshold, direction, label, unit] of [
    [
      "avgRegionalP95",
      "latency_increase",
      ALERT_THRESHOLDS.latencyWarning,
      1,
      "Average regional p95",
      "ms",
    ],
    [
      "errorRate",
      "error_rate_increase",
      ALERT_THRESHOLDS.errorWarning,
      1,
      "Weighted error rate",
      "%",
    ],
    [
      "requests",
      "traffic_decline",
      ALERT_THRESHOLDS.trafficDrop,
      -1,
      "Daily requests",
      "req/day",
    ],
    [
      "spend",
      "cost_increase",
      ALERT_THRESHOLDS.costWarning,
      1,
      "Daily valid spend",
      "USD/day",
    ],
  ]) {
    const diff = change(recent[metric], base[metric]);
    if (
      diff != null &&
      (direction === 1 ? diff > threshold : diff < -threshold)
    ) {
      const severity =
        type === "traffic_decline"
          ? "info"
          : type === "latency_increase" && diff > ALERT_THRESHOLDS.latencyCritical
            ? "critical"
            : "warning";
      const verb = diff >= 0 ? "increased" : "decreased";
      out.push({
        id: `${type}-${scope.slug}`,
        service: scope.service,
        serviceId: scope.serviceId ?? null,
        severity,
        type,
        unit,
        title: `${type.replaceAll("_", " ").replace(/^./, (s) => s.toUpperCase())}`,
        description: `${label} ${verb} ${Math.abs(diff * 100).toFixed(1)}% versus the prior ${baseline.length} available days.`,
        baselineValue: base[metric],
        recentValue: recent[metric],
        percentageChange: diff * 100,
        evidence: {
          baselineDays: baseline.map((x) => x.date),
          recentDays: last.map((x) => x.date),
          baselineValue: base[metric],
          recentValue: recent[metric],
        },
      });
    }
  }
  return out;
}

function alertRows(db, f) {
  const rank = { critical: 0, warning: 1, info: 2 };
  if (f.service) {
    const svc = db
      .prepare("SELECT id, name FROM services WHERE name = ? AND is_verified = 1")
      .get(f.service);
    if (!svc) return [];
    return evaluateTrendAlerts(trendRows(db, f), {
      service: svc.name,
      serviceId: svc.id,
      slug: svc.name,
    });
  }

  const recognized = db
    .prepare("SELECT id, name FROM services WHERE is_verified = 1 ORDER BY name")
    .all();

  const out = [];
  for (const svc of recognized) {
    const trends = trendRows(db, { ...f, service: svc.name });
    out.push(
      ...evaluateTrendAlerts(trends, {
        service: svc.name,
        serviceId: svc.id,
        slug: svc.name,
      }),
    );
  }

  // Also check overall aggregate trends across recognized services.
  out.push(
    ...evaluateTrendAlerts(trendRows(db, f), {
      service: "All services",
      serviceId: null,
      slug: "aggregate",
    }),
  );

  return out.sort(
    (a, b) =>
      (rank[a.severity] ?? 9) - (rank[b.severity] ?? 9) ||
      Math.abs(b.percentageChange) - Math.abs(a.percentageChange),
  );
}

export function getAlerts(db, f) {
  return alertRows(db, f);
}

export function qualityData(db) {
  const counts = db
    .prepare(
      `SELECT COUNT(*) imported, SUM(is_duplicate=0) uniqueRecords, SUM(is_duplicate=1) duplicates, SUM(p95_ms IS NULL AND is_duplicate=0) missingLatency, SUM(cost_usd<0 AND is_duplicate=0) invalidCost, COUNT(DISTINCT CASE WHEN s.is_verified=0 THEN s.id END) unrecognized FROM usage_records u LEFT JOIN services s ON s.id=u.service_id`,
    )
    .get();
  const issues = db
    .prepare(
      `SELECT q.id,q.issue_type type,q.severity,q.description,u.date,u.raw_service_name service,u.region,u.source_index FROM data_quality_issues q JOIN usage_records u ON u.id=q.usage_record_id ORDER BY CASE q.severity WHEN 'critical' THEN 0 WHEN 'warning' THEN 1 ELSE 2 END,u.date,q.id`,
    )
    .all();
  const batch = db
    .prepare(
      "SELECT source_file sourceFile, imported_at importedAt, record_count recordCount FROM ingestion_batches ORDER BY id DESC LIMIT 1",
    )
    .get();
  const knownTypes = new Set([
    "exact_duplicate",
    "missing_latency",
    "negative_cost",
    "ambiguous_service_identity",
  ]);
  return {
    ...counts,
    otherIssues: issues.filter((issue) => !knownTypes.has(issue.type)).length,
    issues,
    batch,
  };
}
