export async function api<T>(url: string): Promise<T> {
  const response = await fetch(url);
  const body = await response.json();

  if (!response.ok || !body.success)
    throw new Error(body.error?.message || "Unable to load dashboard data.");

  return body.data as T;
}
