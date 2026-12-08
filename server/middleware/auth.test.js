import { describe, it, expect, vi, beforeEach } from "vitest";

const verifyIdTokenMock = vi.fn();
vi.mock("../firebaseServerAuth.js", () => ({
  serverDb: {},
  ensureServerSignedIn: async () => {},
  verifyIdToken: (...args) => verifyIdTokenMock(...args),
}));
vi.mock("firebase/firestore", () => ({ doc: () => ({}), getDoc: async () => ({ exists: () => false }) }));

const { requireAuth, clearAuthCaches, forgetUser } = await import("./auth.js");

async function run(token) {
  const req = { headers: { authorization: `Bearer ${token}` } };
  const res = { status: vi.fn(() => res), json: vi.fn(() => res) };
  const next = vi.fn();
  await requireAuth(req, res, next);
  return { req, res, next };
}

describe("requireAuth", () => {
  beforeEach(() => {
    clearAuthCaches();
    verifyIdTokenMock.mockReset();
  });

  it("keeps the email on req.user when the token comes from the cache", async () => {
    verifyIdTokenMock.mockResolvedValue({ uid: "u1", email: "u1@example.com" });

    const first = await run("t1");
    const second = await run("t1");

    expect(first.req.user).toEqual({ uid: "u1", email: "u1@example.com" });
    expect(second.req.user).toEqual({ uid: "u1", email: "u1@example.com" });
    expect(verifyIdTokenMock).toHaveBeenCalledTimes(1);
  });

  it("forgetUser makes the next call verify the token again", async () => {
    verifyIdTokenMock.mockResolvedValue({ uid: "u1", email: null });
    await run("t1");
    forgetUser("u1");
    await run("t1");
    expect(verifyIdTokenMock).toHaveBeenCalledTimes(2);
  });
});
