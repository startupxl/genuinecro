import { describe, it, expect, vi, beforeEach } from "vitest";
import type { ErrorEvent } from "@sentry/react";

const sentry = vi.hoisted(() => ({
  init: vi.fn(),
  setUser: vi.fn(),
  captureException: vi.fn(),
}));
vi.mock("@sentry/react", () => sentry);

async function freshModule() {
  vi.resetModules();
  return import("./errorTracking");
}

describe("errorTracking (browser)", () => {
  beforeEach(() => {
    sentry.init.mockReset();
    sentry.setUser.mockReset();
    sentry.captureException.mockReset();
  });

  it("does nothing without a DSN", async () => {
    const mod = await freshModule();
    expect(mod.initErrorTracking("")).toBe(false);
    mod.setErrorTrackingUser("uid-1");
    mod.reportError(new Error("boom"));
    expect(sentry.init).not.toHaveBeenCalled();
    expect(sentry.setUser).not.toHaveBeenCalled();
    expect(sentry.captureException).not.toHaveBeenCalled();
  });

  it("initialises without PII or tracing when a DSN is set, then reports", async () => {
    const mod = await freshModule();
    expect(mod.initErrorTracking("https://key@o1.ingest.sentry.example/1")).toBe(true);
    expect(sentry.init).toHaveBeenCalledWith(
      expect.objectContaining({
        tracesSampleRate: 0,
        beforeSend: mod.scrubEvent,
        dataCollection: expect.objectContaining({ userInfo: false, httpBodies: [], stackFrameVariables: false }),
      }),
    );
    mod.setErrorTrackingUser("uid-1");
    expect(sentry.setUser).toHaveBeenLastCalledWith({ id: "uid-1" });
    mod.setErrorTrackingUser(null);
    expect(sentry.setUser).toHaveBeenLastCalledWith(null);
    const err = new Error("boom");
    mod.reportError(err, { where: "test" });
    expect(sentry.captureException).toHaveBeenCalledWith(err, { extra: { where: "test" } });
  });

  it("scrubs emails, query strings, cookies and bodies from events", async () => {
    const { scrubEvent } = await freshModule();
    const event = {
      type: undefined,
      user: { id: "uid-1", email: "someone@example.com", ip_address: "203.0.113.9" },
      request: {
        url: "https://app.genuinecro.example/ga4?code=secret#token",
        query_string: "code=secret",
        cookies: { session: "abc" },
        data: { email: "someone@example.com" },
        headers: { "User-Agent": "test-agent", Authorization: "Bearer t" },
      },
      breadcrumbs: [
        { category: "fetch", data: { url: "/api/ga4/status?token=t", method: "GET" } },
        { category: "navigation", data: { from: "/a?x=1", to: "/b#y" } },
      ],
    } as unknown as ErrorEvent;

    const out = scrubEvent(event);
    expect(out.user).toEqual({ id: "uid-1" });
    expect(out.request).toEqual({
      url: "https://app.genuinecro.example/ga4",
      headers: { "User-Agent": "test-agent" },
    });
    expect(out.breadcrumbs?.[0].data).toEqual({ url: "/api/ga4/status", method: "GET" });
    expect(out.breadcrumbs?.[1].data).toEqual({ from: "/a", to: "/b" });
  });
});
