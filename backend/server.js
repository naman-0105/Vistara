import path from "node:path";
import express from "express";
import cors from "cors";
import { fileURLToPath } from "node:url";
import { config } from "./config.js";
import { openDatabase, seed } from "./db.js";
import {
  dashboardData,
  filtersFromQuery,
  getAlerts,
  qualityData,
  serviceRows,
  trendRows,
} from "./analytics.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const db = openDatabase();

try {
  seed(db);
} catch (error) {
  console.error("Dataset import failed:", error.message);
  if (!db.prepare("SELECT COUNT(*) n FROM ingestion_batches").get().n)
    throw error;

}
const app = express();

app.disable("x-powered-by");

app.use(cors({ origin: process.env.CORS_ORIGIN || false }));

app.use(express.json({ limit: "1mb" }));

app.use((req, _res, next) => {
  console.log(`${new Date().toISOString()} ${req.method} ${req.path}`);
  next();
});

app.get("/api/health", (_req, res) =>
  res.json({
    success: true,
    data: {
      status: "ok",
      database: db.prepare("SELECT 1 ok").get().ok === 1,
      dataset: db.prepare("SELECT COUNT(*) n FROM usage_records").get().n,
      lastImport:
        db
          .prepare(
            "SELECT imported_at FROM ingestion_batches ORDER BY id DESC LIMIT 1",
          )
          .get()?.imported_at || null,
    },
  }),
);

const route = (handler) => (req, res, next) => {
  try {
    res.json({ success: true, data: handler(req) });
  } catch (error) {
    next(error);
  }
};

app.get(
  "/api/dashboard",
  route((req) => dashboardData(db, filtersFromQuery(req.query))),
);

app.get(
  "/api/services",
  route((req) =>
    serviceRows(
      db,
      filtersFromQuery(req.query),
      String(req.query.search || ""),
    ),
  ),
);

app.get(
  "/api/services/:id",
  route((req) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id))
      throw Object.assign(new Error("Service id must be an integer."), {
        status: 400,
        code: "VALIDATION_ERROR",
      });
    const service = db
      .prepare(
        "SELECT id,name,display_name FROM services WHERE id=? AND is_verified=1",
      )
      .get(id);
    if (!service)
      throw Object.assign(new Error("Recognized service not found."), {
        status: 404,
        code: "NOT_FOUND",
      });
    const f = { ...filtersFromQuery(req.query), service: service.name };
    const row = serviceRows(db, f)[0];
    const trends = trendRows(db, f);
    const regions = db
      .prepare(
        `SELECT u.region,SUM(u.requests) requests,SUM(u.errors) errors,CASE WHEN SUM(u.requests)>0 THEN SUM(u.errors)*100.0/SUM(u.requests) ELSE NULL END errorRate,AVG(u.p95_ms) avgRegionalP95,SUM(CASE WHEN u.cost_usd>=0 THEN u.cost_usd ELSE 0 END) spend FROM usage_records u JOIN services s ON s.id=u.service_id WHERE u.is_duplicate=0 AND s.name=? ${f.from ? "AND u.date>=?" : ""} ${f.to ? "AND u.date<=?" : ""} GROUP BY u.region ORDER BY requests DESC`,
      )
      .all(...[service.name, f.from, f.to].filter(Boolean));
    return {
      service: row,
      trends,
      regions,
      alerts: getAlerts(db, f),
      quality: qualityData(db).issues.filter((i) => i.service === service.name),
    };
  }),
);

app.get(
  "/api/trends",
  route((req) => trendRows(db, filtersFromQuery(req.query))),
);

app.get(
  "/api/alerts",
  route((req) => {
    const f = filtersFromQuery(req.query);
    let rows = getAlerts(db, f);
    if (req.query.severity)
      rows = rows.filter((a) => a.severity === req.query.severity);
    return rows;
  }),
);

app.get(
  "/api/data-quality",
  route(() => qualityData(db)),
);

app.use("/api", (_req, res) =>
  res
    .status(404)
    .json({
      success: false,
      error: { code: "NOT_FOUND", message: "API endpoint not found." },
    }),
);

if (config.production) {
  const client = path.resolve(here, "../dist");
  app.use(express.static(client));
  app.get("*", (req, res, next) =>
    req.path.startsWith("/api/")
      ? next()
      : res.sendFile(path.join(client, "index.html")),
  );
}

app.use((err, _req, res, _next) => {
  const status = err.status || 500;
  if (status >= 500) console.error(err);
  res
    .status(status)
    .json({
      success: false,
      error: {
        code: err.code || "INTERNAL_ERROR",
        message:
          status >= 500 && config.production
            ? "An unexpected server error occurred."
            : err.message,
      },
    });
});

const server = app.listen(config.port, () =>
  console.log(`Vistara API listening on http://localhost:${config.port}`),
);

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () =>
    server.close(() => {
      db.close();
      process.exit(0);
    }),
  );
}
