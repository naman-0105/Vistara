export type Service = {
  id: number;
  name: string;
  display_name: string;
  requests: number;
  errors: number;
  errorRate: number | null;
  spend: number;
  avgRegionalP95: number | null;
  latestLatency: number | null;
  latestLatencyDate: string | null;
  latencyObservations: number;
  missingLatency: number;
  observedDays: number;
  latestDate: string | null;
  health: string;
};

export type Trend = {
  date: string;
  requests: number;
  errors: number;
  errorRate: number | null;
  avgRegionalP95: number | null;
  spend: number | null;
  latencyObservations: number;
};

export type Alert = {
  id: string;
  service: string;
  serviceId: number | null;
  severity: string;
  type: string;
  unit: string;
  title: string;
  description: string;
  baselineValue: number;
  recentValue: number;
  percentageChange: number;
  evidence: {
    baselineDays: string[];
    recentDays: string[];
    baselineValue: number;
    recentValue: number;
  };
};

export type QualityIssue = {
  id: number;
  type: string;
  severity: string;
  description: string;
  date: string | null;
  service: string | null;
  region: string | null;
  source_index: number;
};

export type HealthStatus = {
  status: string;
  database: boolean;
  dataset: number;
  lastImport: string | null;
};
