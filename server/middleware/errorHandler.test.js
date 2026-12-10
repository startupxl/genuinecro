import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";

const reportServerError = vi.hoisted(() => vi.fn());
vi.mock("../lib/errorTracking.js", () => ({ reportServerError }));

import { errorHandler } from "./errorHandler.js";

function appThatThrows(err) {
  const app = express();
  app.use(express.json({ limit: "10b" }));
  app.post("/boom", () => {
    throw err;
  });
  app.use(errorHandler);
  return app;
}

describe("errorHandler", () => {
  beforeEach(() => {
    reportServerError.mockReset();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("reports unexpected errors and returns a generic 500", async () => {
    const err = new Error("database exploded");
    const res = await request(appThatThrows(err)).post("/boom");
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ success: false, error: "Something went wrong." });
    expect(reportServerError).toHaveBeenCalledWith(err, expect.objectContaining({ method: "POST" }));
  });

  it("returns 413 for oversized bodies without reporting", async () => {
    const res = await request(appThatThrows(new Error("unused")))
      .post("/boom")
      .set("Content-Type", "application/json")
      .send(JSON.stringify({ text: "far more than ten bytes" }));
    expect(res.status).toBe(413);
    expect(reportServerError).not.toHaveBeenCalled();
  });

  it("returns 400 for malformed JSON without reporting", async () => {
    const res = await request(appThatThrows(new Error("unused")))
      .post("/boom")
      .set("Content-Type", "application/json")
      .send("{nope");
    expect(res.status).toBe(400);
    expect(reportServerError).not.toHaveBeenCalled();
  });
});
