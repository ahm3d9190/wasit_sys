/**
 * Isolated Developer Portal Auth & API Client Helper.
 * Keeps developer Bearer & CSRF tokens strictly in memory (never localStorage/sessionStorage)
 * alongside HttpOnly cookies set by the backend.
 */

let devCsrfToken: string | null = null;
let devBearerToken: string | null = null;

export function setDevAuthCredentials(csrfToken: string | null, bearerToken?: string | null): void {
  devCsrfToken = csrfToken;
  if (bearerToken !== undefined) {
    devBearerToken = bearerToken;
  }
}

export function clearDevAuthCredentials(): void {
  devCsrfToken = null;
  devBearerToken = null;
}

export class DevApiError extends Error {
  status: number;
  code: string;
  details?: Record<string, unknown>;

  constructor(message: string, status: number, code = "DEV_API_ERROR", details?: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export async function devApiRequest<T>(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    idempotencyKey?: string;
  } = {}
): Promise<T> {
  const method = (options.method || "GET").toUpperCase();
  const headers: Record<string, string> = {};
  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  if (devBearerToken) {
    headers["Authorization"] = `Bearer ${devBearerToken}`;
  }
  if (["POST", "PUT", "PATCH", "DELETE"].includes(method) && devCsrfToken) {
    headers["X-Dev-CSRF-Token"] = devCsrfToken;
  }
  if (options.idempotencyKey) {
    headers["Idempotency-Key"] = options.idempotencyKey;
  }

  const res = await fetch(`/api/dev${path}`, {
    method,
    headers,
    credentials: "include",
    cache: "no-store",
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const text = await res.text();
  let data: Record<string, unknown> = {};
  try {
    data = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    data = { message: text || "استجابة غير متوقعة من الخادم" };
  }

  if (!res.ok) {
    throw new DevApiError(
      String(data.error || data.message || `خطأ في الخادم (${res.status})`),
      res.status,
      String(data.code || "DEV_API_ERROR"),
      data
    );
  }

  return data as T;
}
