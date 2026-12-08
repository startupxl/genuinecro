import { describe, it, expect, vi } from "vitest";
import fs from "fs";
import path from "path";

// A quick check that runs with every `vitest run`: the collections account
// deletion touches and the rules that let the server touch them stay in step.
// firestoreRules.emulator.test.js runs the real rules (npm run test:rules).

vi.mock("./firebaseServerAuth.js", () => ({ serverDb: {}, ensureServerSignedIn: async () => {} }));
const { USER_ID_COLLECTIONS, UID_KEYED_COLLECTIONS } = await import("./lib/accountDeletion.js");

const rules = fs.readFileSync(path.join(import.meta.dirname, "..", "firestore.rules"), "utf8");
const SERVER = /isServerUser\(\)|request\.auth\.token\.email == "experiments@genuinecro\.com"/;

// collection -> [{ ops: ["read", "delete"], condition }]
function parseRules(text) {
  const blocks = {};
  for (const [, name, body] of text.matchAll(/match \/(\w+)\/\{\w+\} \{([\s\S]*?)\n    \}/g)) {
    blocks[name] = [...body.replace(/\/\/.*$/gm, "").matchAll(/allow ([\w, ]+):\s*if ([\s\S]*?);/g)].map(([, ops, condition]) => ({
      ops: ops.split(",").map((s) => s.trim()),
      condition: condition.replace(/\s+/g, " "),
    }));
  }
  return blocks;
}

const blocks = parseRules(rules);
const grants = (name, op) =>
  (blocks[name] || []).filter((a) => a.ops.includes(op) || a.ops.includes(op === "delete" ? "write" : "read") || (op === "list" && a.ops.includes("read")));

describe("firestore.rules and account deletion", () => {
  const all = [...USER_ID_COLLECTIONS, ...UID_KEYED_COLLECTIONS, "ga4OAuthStates"];

  it.each(all)("the server user may delete from %s", (name) => {
    expect(blocks[name], `no match block for ${name}`).toBeDefined();
    expect(grants(name, "delete").some((a) => SERVER.test(a.condition))).toBe(true);
  });

  it.each([...USER_ID_COLLECTIONS, "ga4OAuthStates"])("the server user may query %s by owner", (name) => {
    expect(grants(name, "list").some((a) => SERVER.test(a.condition))).toBe(true);
  });

  // History owners could never delete; the new grants must stay server-only.
  it.each(["analyses", "actionItems", "scanJobs", "siteSettings", "monitoringAlerts", "funnelRuns"])(
    "owners still can't delete from %s",
    (name) => {
      for (const a of grants(name, "delete")) {
        if (a.condition === "false") continue;
        expect(a.condition, `${name}: ${a.ops} if ${a.condition}`).toMatch(/^isServerUser\(\)$/);
      }
    },
  );
});
