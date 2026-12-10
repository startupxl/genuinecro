import { describe, it, expect, vi, beforeEach } from "vitest";

const sentry = vi.hoisted(() => {
  const scope = { setUser: vi.fn(), setTag: vi.fn() };
  return {
    scope,
    init: vi.fn(),
    captureException: vi.fn(),
    withScope: vi.fn((fn) => fn(scope)),
  };
});
vi.mock("@sentry/node", () => sentry);

async function freshModule() {
  vi.resetModules();
  return import("./errorTracking.js");
}

describe("server errorTracking", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("does nothing without a DSN", async () => {
    const mod = await freshModule();
    expect(mod.initServerErrorTracking({ dsn: "" })).toBe(false);
    mod.reportServerError(new Error("boom"), { method: "GET", url: "/api/x" });
    expect(sentry.init).not.toHaveBeenCalled();
    expect(sentry.captureException).not.toHaveBeenCalled();
  });

  it("reports with the uid and route (no query string) once a DSN is set", async () => {
    const mod = await freshModule();
    expect(mod.initServerErrorTracking({ dsn: "https://key@o1.ingest.sentry.example/1" })).toBe(true);
    expect(sentry.init).toHaveBeenCalledWith(
      expect.objectContaining({
        tracesSampleRate: 0,
        beforeSend: mod.scrubEvent,
        dataCollection: expect.objectContaining({ userInfo: false, httpBodies: [], stackFrameVariables: false }),
      }),
    );
    const err = new Error("boom");
    mod.reportServerError(err, { method: "POST", originalUrl: "/api/ga4/status?code=secret", user: { uid: "uid-1", email: "a@example.com" } });
    expect(sentry.scope.setUser).toHaveBeenCalledWith({ id: "uid-1" });
    expect(sentry.scope.setTag).toHaveBeenCalledWith("route", "POST /api/ga4/status");
    expect(sentry.captureException).toHaveBeenCalledWith(err);
  });

  it("reports errors raised outside a request", async () => {
    const mod = await freshModule();
    mod.initServerErrorTracking({ dsn: "https://key@o1.ingest.sentry.example/1" });
    mod.reportServerError(new Error("background"));
    expect(sentry.scope.setUser).not.toHaveBeenCalled();
    expect(sentry.captureException).toHaveBeenCalledTimes(1);
  });

  it("keeps only method, path and uid in events", async () => {
    const { scrubEvent } = await freshModule();
    const out = scrubEvent({
      user: { id: "uid-1", email: "a@example.com", ip_address: "203.0.113.9" },
      request: {
        method: "POST",
        url: "https://app.genuinecro.example/api/contact?x=1",
        data: '{"email":"a@example.com"}',
        cookies: { s: "1" },
        headers: { authorization: "Bearer t", "x-figma-token": "f" },
        query_string: "x=1",
      },
      breadcrumbs: [{ category: "http", data: { url: "https://api.example/v1?key=k" } }],
    });
    expect(out.user).toEqual({ id: "uid-1" });
    expect(out.request).toEqual({ method: "POST", url: "https://app.genuinecro.example/api/contact" });
    expect(out.breadcrumbs[0].data.url).toBe("https://api.example/v1");
  });
});
