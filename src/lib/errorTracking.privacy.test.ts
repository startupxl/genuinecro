import { it, expect } from "vitest";
import * as Sentry from "@sentry/react";
import { initErrorTracking, reportError, setErrorTrackingUser } from "./errorTracking";

// Runs the real Sentry browser client (no mocks) with a transport that keeps
// envelopes in memory, and checks what would actually leave the browser.
it("sends the error and uid but no query strings, emails or cookies", async () => {
  const sent: string[] = [];
  window.history.pushState({}, "", "/integrations/ga4?code=QSECRET123#tok=HSECRET");
  document.cookie = "sid=CSECRET123";
  initErrorTracking("https://publickey@o1.ingest.sentry.example/1", {
    transport: () => ({
      send: async (envelope) => {
        sent.push(JSON.stringify(envelope));
        return {};
      },
      flush: async () => true,
    }),
  });
  setErrorTrackingUser("uid-9");
  Sentry.setUser({ id: "uid-9", email: "ESECRET@example.com" });
  Sentry.addBreadcrumb({ category: "fetch", data: { url: "/api/ga4/status?token=BSECRET" } });
  reportError(new Error("browser kaboom"));
  await Sentry.flush(2000);

  const all = sent.join("\n");
  expect(all).toContain("browser kaboom");
  expect(all).toContain("uid-9");
  for (const secret of ["QSECRET123", "HSECRET", "CSECRET123", "ESECRET", "BSECRET"]) {
    expect(all, secret).not.toContain(secret);
  }
});
