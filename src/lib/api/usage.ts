import { apiFetch } from "./apiFetch";

/** The audit allowance as the server counts and enforces it (GET /api/usage). */
export interface ServerUsage {
  plan: string;
  used: number;
  limit: number;
  windowStart: string | null;
  resetsAt: string | null;
}

/** Null when the server can't be asked (offline, older server): callers fall back to their own count. */
export async function getServerUsage(): Promise<ServerUsage | null> {
  try {
    const res = await apiFetch("/api/usage");
    if (!res.ok) return null;
    const body = await res.json();
    if (!body?.success || typeof body.used !== "number" || typeof body.limit !== "number") return null;
    return { plan: body.plan, used: body.used, limit: body.limit, windowStart: body.windowStart ?? null, resetsAt: body.resetsAt ?? null };
  } catch {
    return null;
  }
}
