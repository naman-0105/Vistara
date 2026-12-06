const API_BASE = (import.meta.env.VITE_API_URL || "").replace(/\/+$/, "");

export async function api<T>(url: string): Promise<T> {
  const response = await fetch(`${API_BASE}${url}`);
  const body = await response.json();

  if (!response.ok || !body.success)
    throw new Error(body.error?.message || "Unable to load dashboard data.");

  return body.data as T;
}
