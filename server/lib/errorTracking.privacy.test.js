import { it, expect, vi } from "vitest";
import express from "express";
import request from "supertest";
import * as Sentry from "@sentry/node";
import { initServerErrorTracking } from "./errorTracking.js";
import { errorHandler } from "../middleware/errorHandler.js";

// Runs the real Sentry Node client (no mocks) with a transport that keeps
// envelopes in memory, and checks what would actually leave the server.
it("sends the error, uid and route but no query, headers, cookies, body, email or locals", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const secret = (name) => `${name}${Math.random().toString(36).slice(2)}`;
  const s = {
    query: secret("q"), header: secret("h"), cookie: secret("c"),
    body: secret("b"), email: `${secret("e")}@example.com`, local: secret("l"),
  };
  const sent = [];
  initServerErrorTracking({
    dsn: "https://publickey@o1.ingest.sentry.example/1",
    overrides: {
      transport: () => ({
        send: async (envelope) => {
          sent.push(JSON.stringify(envelope));
          return {};
        },
        flush: async () => true,
      }),
    },
  });

  const app = express();
  app.use(express.json());
  app.post("/api/thing", (req, _res, next) => {
    req.user = { uid: "uid-123", email: s.email };
    const localValue = s.local;
    next(new Error(`server kaboom ${localValue.length}`));
  });
  app.use(errorHandler);

  const res = await request(app)
    .post(`/api/thing?token=${s.query}`)
    .set("Authorization", `Bearer ${s.header}`)
    .set("Cookie", `sid=${s.cookie}`)
    .send({ email: s.body });
  expect(res.status).toBe(500);
  await Sentry.flush(2000);

  const all = sent.join("\n");
  expect(all).toContain("server kaboom");
  expect(all).toContain("uid-123");
  expect(all).toContain("POST /api/thing");
  for (const [name, value] of Object.entries(s)) expect(all, name).not.toContain(value);
});
