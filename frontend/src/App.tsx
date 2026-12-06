import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Link,
  NavLink,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useParams,
} from "react-router-dom";

import {
  Activity,
  ArrowLeft,
  Bell,
  Check,
  CircleAlert,
  Database,
  LayoutDashboard,
  Menu,
  RefreshCw,
  RotateCcw,
  Search,
  Server,
  ShieldCheck,
  X,
} from "lucide-react";

import {
  Area,
  AreaChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip as ChartTooltip,
  XAxis,
  YAxis,
} from "recharts";

import { api } from "./api";
import type {
  Alert,
  HealthStatus,
  QualityIssue,
  Service,
  Trend,
} from "./types";

type Dashboard = {
  kpis: {
    requests: number;
    errors: number;
    errorRate: number | null;
    spend: number;
    avgRegionalP95: number | null;
    services: number;
    latencyObservations: number;
  };
  dataQuality: {
    issues: number;
    breakdown: { type: string; severity: string; count: number }[];
  };
  alertSummary: { total: number; critical: number; warning: number };
  services: Service[];
};

const DEFAULT_FROM = "2026-10-01";
const DEFAULT_TO = "2026-10-30";

const fmt = (n: number | null | undefined, digits = 0) =>
  n == null
    ? "—"
    : new Intl.NumberFormat("en-US", { maximumFractionDigits: digits }).format(
        n,
      );

const fmtCompact = (n: number) => {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${Math.round(n / 1_000)}k`;
  return String(Math.round(n));
};

const money = (n: number | null | undefined, digits = 0) =>
  n == null
    ? "—"
    : new Intl.NumberFormat("en-US", {
        style: "currency",
        currency: "USD",
        maximumFractionDigits: digits,
      }).format(n);

const title = (s: string) =>
  s.replace(/_/g, " ").replace(/\b\w/g, (x) => x.toUpperCase());

const shortDate = (iso: string) => {
  const parts = iso.split("-");
  if (parts.length !== 3) return iso;
  const months = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
  ];
  const m = Number(parts[1]) - 1;
  return `${months[m] || parts[1]} ${Number(parts[2])}`;
};

const formatMetricWithUnit = (val: number | null | undefined, unit: string) => {
  if (val == null) return "—";
  if (unit === "%") return `${val.toFixed(2)}%`;
  if (unit === "ms") return `${fmt(val, 1)} ms`;
  if (unit === "USD/day") return `${money(val, 2)}/day`;
  if (unit === "req/day") return `${fmt(val, 0)} req/day`;
  return fmt(val, 2);
};

function App() {
  const [from, setFrom] = useState(DEFAULT_FROM);
  const [to, setTo] = useState(DEFAULT_TO);
  const [service, setService] = useState("");
  const [services, setServices] = useState<Service[]>([]);
  const [alertCount, setAlertCount] = useState<number>(0);
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

  const location = useLocation();
  const navigate = useNavigate();

  const qs = useMemo(() => {
    const p = new URLSearchParams();
    if (from) p.set("from", from);
    if (to) p.set("to", to);
    if (service) p.set("service", service);
    return p.toString();
  }, [from, to, service]);

  const dateQs = useMemo(() => {
    const p = new URLSearchParams();
    if (from) p.set("from", from);
    if (to) p.set("to", to);
    return p.toString();
  }, [from, to]);

  useEffect(() => {
    api<Service[]>(`/api/services?${dateQs}`)
      .then(setServices)
      .catch(() => {});
  }, [dateQs, refreshKey]);

  useEffect(() => {
    api<Alert[]>(`/api/alerts?${qs}`)
      .then((rows) => setAlertCount(rows.length))
      .catch(() => {});
  }, [qs, refreshKey]);

  useEffect(() => {
    api<HealthStatus>("/api/health")
      .then(setHealth)
      .catch(() => {});
  }, [refreshKey]);

  const nav = [
    ["Overview", "/", LayoutDashboard],
    ["Services", "/services", Server],
    ["Alerts", "/alerts", Bell],
    ["Data quality", "/data-quality", Database],
  ] as const;

  const current =
    nav.find((x) => x[1] === location.pathname)?.[0] || "Service details";

  const isDataQuality = location.pathname === "/data-quality";
  const isServiceDetail = location.pathname.startsWith("/services/");
  const hasCustomFilters =
    from !== DEFAULT_FROM || to !== DEFAULT_TO || service !== "";

  const handleResetFilters = () => {
    setFrom(DEFAULT_FROM);
    setTo(DEFAULT_TO);
    setService("");
    if (isServiceDetail) navigate("/services");
  };

  const handleServiceFilterChange = (nextService: string) => {
    setService(nextService);
    if (isServiceDetail) {
      if (!nextService) {
        navigate("/services");
      } else {
        const match = services.find((s) => s.name === nextService);
        if (match) navigate(`/services/${match.id}`);
      }
    }
  };

  return (
    <div className="shell">
      <aside className={`sidebar ${mobileOpen ? "open" : ""}`}>
        <div className="brand">
          <div className="brandmark">
            <Activity size={20} />
          </div>
          <span>
            vistara<span className="brand-dot">.</span>
          </span>
          <button
            className="mobile-close"
            aria-label="Close navigation"
            onClick={() => setMobileOpen(false)}
          >
            <X size={20} />
          </button>
        </div>

        <div className="nav-label">OBSERVABILITY</div>
        <nav aria-label="Main navigation">
          {nav.map(([label, path, Icon]) => (
            <NavLink
              key={path}
              to={path}
              end={path === "/"}
              onClick={() => setMobileOpen(false)}
              className={({ isActive }) =>
                `nav-item ${isActive || (path === "/services" && isServiceDetail) ? "active" : ""}`
              }
            >
              <Icon size={18} />
              <span>{label}</span>
              {label === "Alerts" && alertCount > 0 && (
                <span className="nav-badge" aria-label={`${alertCount} active alerts`}>
                  {alertCount}
                </span>
              )}
            </NavLink>
          ))}
        </nav>
      </aside>

      <div className="main-area">
        <header className="topbar">
          <div className="topbar-left">
            <button
              className="hamburger"
              aria-label="Open navigation"
              onClick={() => setMobileOpen(true)}
            >
              <Menu size={20} />
            </button>
            <div className="breadcrumb">
              Vistara <span>/</span> <b>{current}</b>
            </div>
          </div>
          <div className="top-actions">
            <button
              type="button"
              className="refresh-button"
              onClick={() => setRefreshKey((k) => k + 1)}
              title="Refresh dashboard data"
            >
              <RefreshCw size={15} />
              <span>Refresh</span>
            </button>
          </div>
        </header>

        <main>
          <div className="page-heading">
            <div>
              <div className="eyebrow">SERVICE INTELLIGENCE</div>
              <h1>{current}</h1>
              <p>
                {current === "Overview"
                  ? "Traffic, reliability, latency, and valid spend across recognized services."
                  : current === "Services"
                    ? "Compare traffic volume, weighted error rates, latency, and spend by service."
                    : current === "Service details"
                      ? "Daily trends, regional breakdown, and quality observations."
                      : current === "Alerts"
                        ? "Deterministic trend signals comparing the latest 3 available days against the prior 7."
                        : "Ingestion validation, duplicate handling, and source-record provenance."}
              </p>
            </div>

            {!isDataQuality && (
              <div className="filter-bar" role="region" aria-label="Data filters">
                <label>
                  <span>FROM</span>
                  <input
                    type="date"
                    value={from}
                    onChange={(e) => setFrom(e.target.value)}
                  />
                </label>
                <div className="filter-divider" />
                <label>
                  <span>TO</span>
                  <input
                    type="date"
                    value={to}
                    onChange={(e) => setTo(e.target.value)}
                  />
                </label>
                <div className="filter-divider" />
                <label className="service-select">
                  <span>SERVICE</span>
                  <select
                    value={service}
                    onChange={(e) => handleServiceFilterChange(e.target.value)}
                  >
                    <option value="">All services</option>
                    {services.map((s) => (
                      <option key={s.id} value={s.name}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </label>
                {hasCustomFilters && (
                  <>
                    <div className="filter-divider" />
                    <button
                      type="button"
                      className="filter-reset"
                      onClick={handleResetFilters}
                      title="Reset filters"
                    >
                      <RotateCcw size={14} />
                      <span>Reset</span>
                    </button>
                  </>
                )}
              </div>
            )}
          </div>

          <Routes>
            <Route
              path="/"
              element={<Overview qs={qs} refreshKey={refreshKey} />}
            />
            <Route
              path="/services"
              element={
                <Services
                  qs={qs}
                  services={services}
                  refreshKey={refreshKey}
                />
              }
            />
            <Route
              path="/services/:id"
              element={
                <ServiceDetail
                  dateQs={dateQs}
                  refreshKey={refreshKey}
                  onSelectService={setService}
                />
              }
            />
            <Route
              path="/alerts"
              element={<Alerts qs={qs} refreshKey={refreshKey} />}
            />
            <Route
              path="/data-quality"
              element={<DataQuality refreshKey={refreshKey} />}
            />
            <Route
              path="*"
              element={<Overview qs={qs} refreshKey={refreshKey} />}
            />
          </Routes>
        </main>
      </div>

      {mobileOpen && (
        <button
          className="backdrop"
          aria-label="Close navigation"
          onClick={() => setMobileOpen(false)}
        />
      )}
    </div>
  );
}

function Loading() {
  return (
    <div className="loading">
      <div className="spinner" />
      <span>Loading service intelligence…</span>
    </div>
  );
}

function ErrorBox({
  error,
  onRetry,
}: {
  error: string;
  onRetry?: () => void;
}) {
  return (
    <div className="error-box" role="alert">
      <div className="error-box-msg">
        <CircleAlert size={18} />
        <span>{error}</span>
      </div>
      {onRetry && (
        <button type="button" className="retry-button" onClick={onRetry}>
          <RefreshCw size={14} />
          Retry
        </button>
      )}
    </div>
  );
}

function useData<T>(url: string, refreshKey = 0) {
  const [localTick, setLocalTick] = useState(0);
  const [state, setState] = useState<{
    data: T | null;
    error: string;
    loading: boolean;
  }>({ data: null, error: "", loading: true });

  const retry = useCallback(() => setLocalTick((t) => t + 1), []);

  useEffect(() => {
    let active = true;
    setState((s) => ({ ...s, loading: true, error: "" }));
    api<T>(url)
      .then((data) => {
        if (active) setState({ data, error: "", loading: false });
      })
      .catch((e) => {
        if (active) setState({ data: null, error: e.message, loading: false });
      });
    return () => {
      active = false;
    };
  }, [url, refreshKey, localTick]);

  return { ...state, retry };
}

function Overview({ qs, refreshKey }: { qs: string; refreshKey: number }) {
  const dash = useData<Dashboard>(`/api/dashboard?${qs}`, refreshKey);
  const trends = useData<Trend[]>(`/api/trends?${qs}`, refreshKey);
  const alerts = useData<Alert[]>(`/api/alerts?${qs}`, refreshKey);

  if (dash.loading) return <Loading />;
  if (dash.error || !dash.data)
    return (
      <ErrorBox
        error={dash.error || "Unable to load overview."}
        onRetry={dash.retry}
      />
    );

  const data = dash.data;

  return (
    <>
      <section className="kpis">
        <Kpi
          label="Total requests"
          value={fmt(data.kpis.requests)}
          note="Non-duplicate recognized traffic"
          icon={<Activity />}
          color="blue"
        />
        <Kpi
          label="Weighted error rate"
          value={
            data.kpis.errorRate == null
              ? "—"
              : `${data.kpis.errorRate.toFixed(2)}%`
          }
          note={`${fmt(data.kpis.errors)} total errors`}
          icon={<ShieldCheck />}
          color="amber"
        />
        <Kpi
          label="Valid spend"
          value={money(data.kpis.spend)}
          note="Negative costs excluded"
          icon={<span className="dollar-icon">$</span>}
          color="violet"
        />
        <Kpi
          label="Recognized services"
          value={fmt(data.kpis.services)}
          note="Verified identities only"
          icon={<Server />}
          color="green"
        />
      </section>

      <section className="section-grid">
        <div className="panel chart-panel">
          <PanelTitle
            title="Daily requests"
            subtitle="Total non-duplicate requests per day"
          />
          {trends.loading ? (
            <Loading />
          ) : trends.error ? (
            <ErrorBox error={trends.error} onRetry={trends.retry} />
          ) : (
            <div className="chart-wrap">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart
                  data={trends.data || []}
                  margin={{ top: 12, right: 16, bottom: 4, left: 4 }}
                >
                  <defs>
                    <linearGradient id="reqFill" x1="0" y1="0" x2="0" y2="1">
                      <stop
                        offset="0%"
                        stopColor="#3b5bdb"
                        stopOpacity={0.14}
                      />
                      <stop
                        offset="95%"
                        stopColor="#3b5bdb"
                        stopOpacity={0}
                      />
                    </linearGradient>
                  </defs>
                  <CartesianGrid
                    strokeDasharray="3 5"
                    vertical={false}
                    stroke="#e8ecf2"
                  />
                  <XAxis
                    dataKey="date"
                    tickFormatter={shortDate}
                    tickLine={false}
                    axisLine={false}
                    minTickGap={24}
                    tick={{ fill: "#647084", fontSize: 12 }}
                  />
                  <YAxis
                    tickFormatter={fmtCompact}
                    tickLine={false}
                    axisLine={false}
                    tick={{ fill: "#647084", fontSize: 12 }}
                    width={48}
                  />
                  <ChartTooltip
                    labelFormatter={(x) => shortDate(String(x))}
                    formatter={(v: any) => [fmt(Number(v)), "Requests"]}
                    contentStyle={{
                      borderRadius: 8,
                      border: "1px solid #e2e8f0",
                      fontSize: 13,
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="requests"
                    stroke="#3b5bdb"
                    strokeWidth={2.2}
                    fill="url(#reqFill)"
                    connectNulls={false}
                    name="Requests"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
          <div className="chart-foot">
            <span>Source observations only; missing dates are not filled.</span>
          </div>
        </div>

        <div className="panel alert-panel">
          <PanelTitle
            title="Needs attention"
            subtitle={`${data.alertSummary.total} active ${data.alertSummary.total === 1 ? "signal" : "signals"}`}
            action={
              <Link to="/alerts">
                View all <span>→</span>
              </Link>
            }
          />
          {alerts.loading ? (
            <Loading />
          ) : alerts.error ? (
            <ErrorBox error={alerts.error} onRetry={alerts.retry} />
          ) : alerts.data?.length ? (
            <div className="alert-list">
              {alerts.data.slice(0, 3).map((a) => (
                <AlertMini key={a.id} alert={a} />
              ))}
            </div>
          ) : (
            <div className="empty small">
              <Check size={18} />
              <span>No trend alerts for this window</span>
            </div>
          )}
        </div>
      </section>

      <section className="charts-three">
        <SingleMetricChart
          title="Weighted error rate"
          subtitle="Daily errors divided by daily requests"
          summary={
            data.kpis.errorRate == null
              ? "—"
              : `${data.kpis.errorRate.toFixed(2)}%`
          }
          data={trends.data || []}
          loading={trends.loading}
          error={trends.error}
          onRetry={trends.retry}
          dataKey="errorRate"
          color="#d97706"
          yFormatter={(v) => `${v.toFixed(1)}%`}
          tooltipFormatter={(v) => [`${v.toFixed(2)}%`, "Error rate"]}
        />
        <SingleMetricChart
          title="Daily valid spend"
          subtitle="Negative costs excluded"
          summary={money(data.kpis.spend)}
          data={trends.data || []}
          loading={trends.loading}
          error={trends.error}
          onRetry={trends.retry}
          dataKey="spend"
          color="#7c3aed"
          yFormatter={(v) => `$${Math.round(v)}`}
          tooltipFormatter={(v) => [money(v, 2), "Valid spend"]}
        />
        <SingleMetricChart
          title="Average regional p95"
          subtitle={`${fmt(data.kpis.latencyObservations)} non-null observations`}
          summary={
            data.kpis.avgRegionalP95 == null
              ? "—"
              : `${fmt(data.kpis.avgRegionalP95, 0)} ms`
          }
          data={trends.data || []}
          loading={trends.loading}
          error={trends.error}
          onRetry={trends.retry}
          dataKey="avgRegionalP95"
          color="#0f766e"
          yFormatter={(v) => `${Math.round(v)} ms`}
          tooltipFormatter={(v) => [`${fmt(v, 1)} ms`, "Avg. regional p95"]}
        />
      </section>

      <ServicesTable services={data.services} />
      <QualityCallout issuesCount={data.dataQuality.issues} />
    </>
  );
}

function SingleMetricChart({
  title: chartTitle,
  subtitle,
  summary,
  data,
  loading,
  error,
  onRetry,
  dataKey,
  color,
  yFormatter,
  tooltipFormatter,
}: {
  title: string;
  subtitle: string;
  summary: string;
  data: Trend[];
  loading: boolean;
  error: string;
  onRetry: () => void;
  dataKey: keyof Trend;
  color: string;
  yFormatter: (v: number) => string;
  tooltipFormatter: (v: number) => [string, string];
}) {
  return (
    <div className="panel chart-panel">
      <div className="panel-title">
        <div>
          <h2>{chartTitle}</h2>
          <p>{subtitle}</p>
        </div>
        <div className="chart-summary-value">{summary}</div>
      </div>
      {loading ? (
        <Loading />
      ) : error ? (
        <ErrorBox error={error} onRetry={onRetry} />
      ) : (
        <div className="chart-wrap compact">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart
              data={data}
              margin={{ top: 10, right: 12, bottom: 4, left: 0 }}
            >
              <CartesianGrid
                strokeDasharray="3 5"
                vertical={false}
                stroke="#e8ecf2"
              />
              <XAxis
                dataKey="date"
                tickFormatter={shortDate}
                tickLine={false}
                axisLine={false}
                minTickGap={28}
                tick={{ fill: "#647084", fontSize: 12 }}
              />
              <YAxis
                tickFormatter={yFormatter}
                tickLine={false}
                axisLine={false}
                tick={{ fill: "#647084", fontSize: 12 }}
                width={54}
              />
              <ChartTooltip
                labelFormatter={(x) => shortDate(String(x))}
                formatter={(v: any) =>
                  v == null ? ["—", chartTitle] : tooltipFormatter(Number(v))
                }
                contentStyle={{
                  borderRadius: 8,
                  border: "1px solid #e2e8f0",
                  fontSize: 13,
                }}
              />
              <Line
                type="monotone"
                dataKey={dataKey as string}
                stroke={color}
                strokeWidth={2.2}
                dot={false}
                connectNulls={false}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}

function Kpi({
  label,
  value,
  note,
  icon,
  color,
}: {
  label: string;
  value: string;
  note: string;
  icon: React.ReactNode;
  color: string;
}) {
  return (
    <div className="panel kpi-card">
      <div className="kpi-top">
        <span>{label}</span>
        <span className={`kpi-icon ${color}`}>{icon}</span>
      </div>
      <div className="kpi-value">{value}</div>
      <div className="kpi-note">{note}</div>
    </div>
  );
}

function PanelTitle({
  title: heading,
  subtitle,
  action,
}: {
  title: string;
  subtitle: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="panel-title">
      <div>
        <h2>{heading}</h2>
        <p>{subtitle}</p>
      </div>
      {action && <div className="panel-action">{action}</div>}
    </div>
  );
}

function AlertMini({ alert }: { alert: Alert }) {
  const inner = (
    <div className={`alert-mini ${alert.severity}`}>
      <div className="severity-mark">
        <CircleAlert size={17} />
      </div>
      <div className="alert-copy">
        <div className="alert-copy-head">
          <b>{alert.service}</b>
          <span className={`severity-pill ${alert.severity}`}>
            {alert.severity}
          </span>
        </div>
        <strong>{alert.title}</strong>
        <p>{alert.description}</p>
        <small>
          Baseline {formatMetricWithUnit(alert.baselineValue, alert.unit)} ·
          Recent {formatMetricWithUnit(alert.recentValue, alert.unit)}
        </small>
      </div>
    </div>
  );

  return alert.serviceId ? (
    <Link to={`/services/${alert.serviceId}`} className="alert-mini-link">
      {inner}
    </Link>
  ) : (
    inner
  );
}

function ServicesTable({ services }: { services: Service[] }) {
  const [sort, setSort] = useState<string>("requests");
  const [dir, setDir] = useState<"asc" | "desc">("desc");

  const toggleSort = (key: string) => {
    if (sort === key) {
      setDir((d) => (d === "desc" ? "asc" : "desc"));
    } else {
      setSort(key);
      setDir(key === "name" ? "asc" : "desc");
    }
  };

  const sorted = [...services].sort((a, b) => {
    const av = (a as any)[sort];
    const bv = (b as any)[sort];
    if (typeof av === "string" && typeof bv === "string") {
      return dir === "asc" ? av.localeCompare(bv) : bv.localeCompare(av);
    }
    const numA = av == null ? -Infinity : Number(av);
    const numB = bv == null ? -Infinity : Number(bv);
    return dir === "asc" ? numA - numB : numB - numA;
  });

  return (
    <section className="panel table-panel">
      <PanelTitle
        title="Service health"
        subtitle="Performance across recognized service identities"
        action={
          <Link to="/services">
            All services <span>→</span>
          </Link>
        }
      />
      {sorted.length === 0 ? (
        <div className="empty">
          <Server size={18} />
          <span>No recognized services match the current filter.</span>
        </div>
      ) : (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                {[
                  ["name", "Service"],
                  ["requests", "Requests"],
                  ["errorRate", "Weighted error rate"],
                  ["avgRegionalP95", "Avg. regional p95"],
                  ["spend", "Valid spend"],
                  ["observedDays", "Observed days"],
                  ["health", "Health"],
                ].map(([key, label]) => (
                  <th
                    key={key}
                    aria-sort={
                      sort === key
                        ? dir === "asc"
                          ? "ascending"
                          : "descending"
                        : "none"
                    }
                  >
                    <button
                      type="button"
                      className="sort-button"
                      onClick={() => toggleSort(key)}
                    >
                      {label}
                      {sort === key && (
                        <span className="sort-arrow">
                          {dir === "asc" ? "↑" : "↓"}
                        </span>
                      )}
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {sorted.map((s) => (
                <tr key={s.id}>
                  <td>
                    <Link to={`/services/${s.id}`} className="service-name">
                      <span className="service-glyph">
                        {s.name.slice(0, 1).toUpperCase()}
                      </span>
                      {s.name}
                    </Link>
                  </td>
                  <td>{fmt(s.requests)}</td>
                  <td>
                    <span
                      className={
                        s.errorRate != null && s.errorRate > 2 ? "text-red" : ""
                      }
                    >
                      {s.errorRate == null ? "—" : `${s.errorRate.toFixed(2)}%`}
                    </span>
                  </td>
                  <td>
                    {s.avgRegionalP95 == null
                      ? "—"
                      : `${fmt(s.avgRegionalP95, 0)} ms`}
                  </td>
                  <td>{money(s.spend)}</td>
                  <td>{fmt(s.observedDays)}</td>
                  <td>
                    <Health status={s.health} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function Health({ status }: { status: string }) {
  const label = status === "no_data" ? "No data" : title(status);
  return (
    <span className={`health ${status}`}>
      <i />
      {label}
    </span>
  );
}

function QualityCallout({ issuesCount }: { issuesCount: number }) {
  if (!issuesCount) return null;
  return (
    <Link to="/data-quality" className="quality-callout">
      <div className="quality-icon">
        <Database size={18} />
      </div>
      <div>
        <b>Data quality review</b>
        <p>
          {fmt(issuesCount)} validation flags recorded across the dataset
          (duplicates, missing p95 observations, negative cost, and ambiguous
          service identities).
        </p>
      </div>
      <span className="quality-cta">
        Review issues <b>→</b>
      </span>
    </Link>
  );
}

function Services({
  qs,
  services,
  refreshKey,
}: {
  qs: string;
  services: Service[];
  refreshKey: number;
}) {
  const [search, setSearch] = useState("");
  const { data, error, loading, retry } = useData<Service[]>(
    `/api/services?${qs}&search=${encodeURIComponent(search)}`,
    refreshKey,
  );
  return (
    <>
      <div className="page-toolbar">
        <div className="searchbox">
          <Search size={17} />
          <input
            aria-label="Search services"
            placeholder="Search recognized services…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <span className="toolbar-meta">
          {data?.length ?? services.length} recognized services
        </span>
      </div>
      {loading ? (
        <Loading />
      ) : error ? (
        <ErrorBox error={error} onRetry={retry} />
      ) : (
        <ServicesTable services={data || []} />
      )}
    </>
  );
}

function ServiceDetail({
  dateQs,
  refreshKey,
  onSelectService,
}: {
  dateQs: string;
  refreshKey: number;
  onSelectService: (name: string) => void;
}) {
  const { id } = useParams();
  const { data, error, loading, retry } = useData<any>(
    `/api/services/${id}?${dateQs}`,
    refreshKey,
  );

  useEffect(() => {
    if (data?.service?.name) {
      onSelectService(data.service.name);
    }
  }, [data?.service?.name, onSelectService]);

  if (loading) return <Loading />;
  if (error || !data)
    return (
      <ErrorBox
        error={error || "Unable to load service details."}
        onRetry={retry}
      />
    );

  const s = data.service as Service;
  const serviceAlerts = (data.alerts || []) as Alert[];

  return (
    <>
      <div className="back-row">
        <Link to="/services" className="back-link" onClick={() => onSelectService("")}>
          <ArrowLeft size={16} />
          <span>Back to services</span>
        </Link>
      </div>

      <div className="detail-hero panel">
        <div className="detail-ident">
          <div className="detail-glyph">{s.name.slice(0, 1).toUpperCase()}</div>
          <div>
            <div className="detail-kicker">RECOGNIZED SERVICE</div>
            <h2>{s.name}</h2>
            <p>
              Observed on {s.observedDays} distinct{" "}
              {s.observedDays === 1 ? "date" : "dates"}
              {s.latestDate ? ` · Latest observation ${s.latestDate}` : ""}
            </p>
          </div>
        </div>
        <Health status={s.health} />
      </div>

      <div className="kpis detail-kpis">
        <Kpi
          label="Requests"
          value={fmt(s.requests)}
          note="Non-duplicate observations"
          icon={<Activity />}
          color="blue"
        />
        <Kpi
          label="Weighted error rate"
          value={s.errorRate == null ? "—" : `${s.errorRate.toFixed(2)}%`}
          note={`${fmt(s.errors)} total errors`}
          icon={<ShieldCheck />}
          color="amber"
        />
        <Kpi
          label="Valid spend"
          value={money(s.spend)}
          note="Negative costs excluded"
          icon={<span className="dollar-icon">$</span>}
          color="violet"
        />
        <Kpi
          label="Avg. regional p95"
          value={s.avgRegionalP95 == null ? "—" : `${fmt(s.avgRegionalP95, 0)} ms`}
          note={
            s.latestLatency != null
              ? `Latest ${fmt(s.latestLatency, 0)} ms (${s.latestLatencyDate}) · ${s.latencyObservations} obs`
              : `${s.latencyObservations} measurements`
          }
          icon={<Activity />}
          color="green"
        />
      </div>

      <section className="section-grid equal">
        <SingleMetricChart
          title="Daily requests"
          subtitle="Non-duplicate request volume"
          summary={fmt(s.requests)}
          data={data.trends || []}
          loading={false}
          error=""
          onRetry={retry}
          dataKey="requests"
          color="#3b5bdb"
          yFormatter={fmtCompact}
          tooltipFormatter={(v) => [fmt(v), "Requests"]}
        />
        <SingleMetricChart
          title="Weighted error rate"
          subtitle="Daily errors divided by daily requests"
          summary={s.errorRate == null ? "—" : `${s.errorRate.toFixed(2)}%`}
          data={data.trends || []}
          loading={false}
          error=""
          onRetry={retry}
          dataKey="errorRate"
          color="#d97706"
          yFormatter={(v) => `${v.toFixed(1)}%`}
          tooltipFormatter={(v) => [`${v.toFixed(2)}%`, "Error rate"]}
        />
      </section>

      <section className="section-grid equal">
        <div className="panel table-panel">
          <PanelTitle
            title="Regional breakdown"
            subtitle="Observed regions only"
          />
          {data.regions?.length ? (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Region</th>
                    <th>Requests</th>
                    <th>Error rate</th>
                    <th>Avg. p95</th>
                    <th>Valid spend</th>
                  </tr>
                </thead>
                <tbody>
                  {data.regions.map((r: any) => (
                    <tr key={r.region || "unknown"}>
                      <td>
                        <b>{r.region || "—"}</b>
                      </td>
                      <td>{fmt(r.requests)}</td>
                      <td>
                        {r.errorRate == null ? "—" : `${r.errorRate.toFixed(2)}%`}
                      </td>
                      <td>
                        {r.avgRegionalP95 == null
                          ? "—"
                          : `${fmt(r.avgRegionalP95, 0)} ms`}
                      </td>
                      <td>{money(r.spend)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="empty">No regional observations in this range.</div>
          )}
        </div>

        <div className="panel alert-panel">
          <PanelTitle
            title="Service signals"
            subtitle="Latest 3 available days vs prior 7"
          />
          {serviceAlerts.length ? (
            <div className="alert-list">
              {serviceAlerts.map((a) => (
                <AlertMini key={a.id} alert={a} />
              ))}
            </div>
          ) : (
            <div className="empty small">
              <Check size={18} />
              <span>No trend alerts for this service in the selected window</span>
            </div>
          )}
        </div>
      </section>

      <div className="panel table-panel">
        <PanelTitle
          title="Related data quality"
          subtitle="Validation issues tied to this service"
        />
        {data.quality.length ? (
          <QualityTable issues={data.quality} />
        ) : (
          <div className="empty">
            <Check size={18} />
            <span>No service-specific data quality issues</span>
          </div>
        )}
      </div>
    </>
  );
}

function Alerts({ qs, refreshKey }: { qs: string; refreshKey: number }) {
  const [severity, setSeverity] = useState("");
  const { data, error, loading, retry } = useData<Alert[]>(
    `/api/alerts?${qs}${severity ? `&severity=${severity}` : ""}`,
    refreshKey,
  );
  return (
    <>
      <div className="page-toolbar">
        <div className="filter-pills" role="group" aria-label="Filter alerts by severity">
          {["", "critical", "warning", "info"].map((x) => (
            <button
              type="button"
              className={severity === x ? "selected" : ""}
              key={x || "all"}
              onClick={() => setSeverity(x)}
            >
              {x ? title(x) : "All signals"}
            </button>
          ))}
        </div>
        <span className="toolbar-meta">
          Heuristic rules · prior 7 available days vs latest 3
        </span>
      </div>

      {loading ? (
        <Loading />
      ) : error ? (
        <ErrorBox error={error} onRetry={retry} />
      ) : data?.length ? (
        <div className="alerts-page">
          {data.map((a) => (
            <div key={a.id} className={`panel alert-card ${a.severity}`}>
              <div className="alert-card-head">
                <span className={`severity-pill large ${a.severity}`}>
                  {a.severity}
                </span>
                <span className="alert-type">{title(a.type)}</span>
                {a.serviceId ? (
                  <Link
                    to={`/services/${a.serviceId}`}
                    className="alert-service-link"
                  >
                    {a.service} →
                  </Link>
                ) : (
                  <span className="alert-service">{a.service}</span>
                )}
              </div>
              <h2>{a.title}</h2>
              <p>{a.description}</p>
              <div className="evidence-grid">
                <div>
                  <span>BASELINE</span>
                  <b>{formatMetricWithUnit(a.baselineValue, a.unit)}</b>
                  <small>{a.evidence.baselineDays?.length} days</small>
                </div>
                <div>
                  <span>RECENT</span>
                  <b>{formatMetricWithUnit(a.recentValue, a.unit)}</b>
                  <small>{a.evidence.recentDays?.length} days</small>
                </div>
                <div>
                  <span>CHANGE</span>
                  <b>
                    {a.percentageChange > 0 ? "+" : ""}
                    {a.percentageChange.toFixed(1)}%
                  </b>
                  <small>heuristic threshold</small>
                </div>
              </div>
              <div className="alert-days">
                Baseline: {a.evidence.baselineDays?.join(", ")} · Recent:{" "}
                {a.evidence.recentDays?.join(", ")}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="panel empty-page">
          <div className="empty-icon">
            <Check size={20} />
          </div>
          <h2>No alerts for this selection</h2>
          <p>
            No services or aggregate metrics crossed the heuristic thresholds, or
            fewer than 2 baseline and 2 recent days were available.
          </p>
        </div>
      )}
    </>
  );
}

function DataQuality({ refreshKey }: { refreshKey: number }) {
  const { data, error, loading, retry } = useData<any>(
    "/api/data-quality",
    refreshKey,
  );
  const [issueFilter, setIssueFilter] = useState("");

  if (loading) return <Loading />;
  if (error || !data)
    return (
      <ErrorBox
        error={error || "Unable to load data quality report."}
        onRetry={retry}
      />
    );

  const issues = (data.issues || []) as QualityIssue[];
  const issueTypes = Array.from(new Set(issues.map((i) => i.type)));
  const filteredIssues = issueFilter
    ? issues.filter((i) => i.type === issueFilter)
    : issues;

  return (
    <>
      <section className="quality-banner">
        <div className="quality-banner-icon">
          <Database size={20} />
        </div>
        <div>
          <span>INGESTION SUMMARY</span>
          <h2>Full batch validation &amp; provenance</h2>
          <p>
            {fmt(data.batch?.recordCount ?? data.imported)} source records ·
            imported{" "}
            {data.batch?.importedAt
              ? new Date(data.batch.importedAt).toLocaleString()
              : "—"}{" "}
            · original records preserved
          </p>
        </div>
        <div className="batch-file">
          <span>SOURCE FILE</span>
          <b>{data.batch?.sourceFile || "—"}</b>
        </div>
      </section>

      <section className="quality-kpis">
        <QualityKpi
          label="Imported records"
          value={data.imported}
          note="As supplied by source"
        />
        <QualityKpi
          label="Unique records"
          value={data.uniqueRecords}
          note="Non-duplicate rows"
        />
        <QualityKpi
          label="Exact duplicates"
          value={data.duplicates}
          note="Excluded from metrics"
          warn={data.duplicates > 0}
        />
        <QualityKpi
          label="Missing p95"
          value={data.missingLatency}
          note="Kept null; skipped in avg"
          warn={data.missingLatency > 0}
        />
        <QualityKpi
          label="Negative costs"
          value={data.invalidCost}
          note="Excluded from valid spend"
          warn={data.invalidCost > 0}
        />
        <QualityKpi
          label="Unverified identities"
          value={data.unrecognized}
          note="Capitalization ambiguity"
          warn={data.unrecognized > 0}
        />
        <QualityKpi
          label="Other issues"
          value={data.otherIssues}
          note="Invalid dates or counts"
          warn={data.otherIssues > 0}
        />
      </section>

      <div className="page-toolbar">
        <div className="filter-pills" role="group" aria-label="Filter issues by type">
          <button
            type="button"
            className={issueFilter === "" ? "selected" : ""}
            onClick={() => setIssueFilter("")}
          >
            All issues ({issues.length})
          </button>
          {issueTypes.map((type) => {
            const count = issues.filter((i) => i.type === type).length;
            return (
              <button
                type="button"
                key={type}
                className={issueFilter === type ? "selected" : ""}
                onClick={() => setIssueFilter(type)}
              >
                {title(type)} ({count})
              </button>
            );
          })}
        </div>
      </div>

      <section className="panel table-panel">
        <PanelTitle
          title="Issue register"
          subtitle={`${filteredIssues.length} quality ${filteredIssues.length === 1 ? "observation" : "observations"} with source-record provenance`}
        />
        {filteredIssues.length ? (
          <QualityTable issues={filteredIssues} />
        ) : (
          <div className="empty">
            <Check size={18} />
            <span>No quality issues found</span>
          </div>
        )}
      </section>
    </>
  );
}

function QualityKpi({
  label,
  value,
  note,
  warn = false,
}: {
  label: string;
  value: number;
  note: string;
  warn?: boolean;
}) {
  return (
    <div className="panel quality-kpi">
      <span>{label}</span>
      <b className={warn ? "warn-number" : ""}>{fmt(value)}</b>
      <small>{note}</small>
    </div>
  );
}

function QualityTable({ issues }: { issues: QualityIssue[] }) {
  return (
    <div className="table-scroll">
      <table>
        <thead>
          <tr>
            <th>Source row</th>
            <th className="date-col">Date</th>
            <th>Service</th>
            <th>Region</th>
            <th>Issue type</th>
            <th>Severity</th>
            <th>Details</th>
          </tr>
        </thead>
        <tbody>
          {issues.map((i) => (
            <tr key={i.id}>
              <td>{Number(i.source_index) + 1}</td>
              <td className="date-cell">{i.date || "—"}</td>
              <td>{i.service || "Unassigned"}</td>
              <td>{i.region || "—"}</td>
              <td>{title(i.type)}</td>
              <td>
                <span className={`severity-pill ${i.severity}`}>
                  {i.severity}
                </span>
              </td>
              <td className="quality-description">{i.description}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default App;
