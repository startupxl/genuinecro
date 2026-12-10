import { describe, it, expect, vi, beforeEach, afterAll } from "vitest";
import { initializeApp, deleteApp } from "firebase/app";
import { getFirestore, connectFirestoreEmulator, doc, setDoc, getDoc, getDocs, deleteDoc, updateDoc, collection, query, where, terminate } from "firebase/firestore";

// Runs firestore.rules in the Firestore emulator, with deleteAccountData
// signed in as the server user. Skipped unless the emulator is running:
//   npm run test:rules
// (firebase emulators:exec starts it and sets FIRESTORE_EMULATOR_HOST.)

vi.mock("./firebaseServerAuth.js", () => ({ serverDb: {}, ensureServerSignedIn: async () => {} }));
const { deleteAccountData, USER_ID_COLLECTIONS } = await import("./lib/accountDeletion.js");

const HOST = process.env.FIRESTORE_EMULATOR_HOST;
const PROJECT = process.env.GCLOUD_PROJECT || "demo-genuinecro";
const SERVER_EMAIL = "experiments@genuinecro.com";
const OWNER = "owner-uid";
const STRANGER = "stranger-uid";

const apps = [];
function dbAs(token) {
  const app = initializeApp({ projectId: PROJECT, apiKey: "fake" }, `t-${apps.length}`);
  apps.push(app);
  const db = getFirestore(app);
  const [host, port] = HOST.split(":");
  connectFirestoreEmulator(db, host, Number(port), token ? { mockUserToken: token } : undefined);
  return db;
}

const allowed = (p) => p.then(() => true, (err) => (err.code === "permission-denied" ? false : Promise.reject(err)));

describe.skipIf(!HOST)("firestore.rules (emulator): account deletion", () => {
  let server, owner, stranger;

  beforeEach(async () => {
    await fetch(`http://${HOST}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: "DELETE" });
    server ??= dbAs({ sub: "server-uid", email: SERVER_EMAIL });
    owner ??= dbAs({ sub: OWNER, email: "owner@example.com" });
    stranger ??= dbAs({ sub: STRANGER, email: "stranger@example.com" });

    // Seed through the rules, as the app does: the owner writes what the
    // browser writes, the server user writes the rest.
    const mine = { userId: OWNER };
    await setDoc(doc(owner, "users", OWNER), { email: "owner@example.com" });
    for (const name of ["analyses", "actionItems", "scanJobs", "siteSettings", "monitoringAlerts", "sharedReports", "funnels", "funnelRuns"]) {
      await setDoc(doc(owner, name, `${name}-1`), mine);
    }
    await setDoc(doc(server, "monitoringSchedule", "sched-1"), mine);
    await setDoc(doc(server, "usage", OWNER), { count: 1 });
    await setDoc(doc(server, "subscriptions", OWNER), { status: "cancelled", paypal_subscription_id: "I-1" });
    await setDoc(doc(server, "ga4Connections", OWNER), { refreshToken: "r" });
    await setDoc(doc(server, "ga4OAuthStates", "state-1"), { uid: OWNER });
    // Someone else's data must survive.
    await setDoc(doc(stranger, "analyses", "theirs"), { userId: STRANGER });
  });

  afterAll(async () => {
    for (const app of apps) {
      await terminate(getFirestore(app));
      await deleteApp(app);
    }
  });

  it("lets the server user delete everything the owner has", async () => {
    const result = await deleteAccountData(OWNER, { db: server, signIn: async () => {}, uploadsDir: "/nonexistent" });

    for (const name of USER_ID_COLLECTIONS) {
      expect((await getDocs(query(collection(server, name), where("userId", "==", OWNER)))).size, name).toBe(0);
    }
    for (const name of ["usage", "subscriptions", "ga4Connections"]) {
      expect((await getDoc(doc(server, name, OWNER))).exists(), name).toBe(false);
    }
    expect((await getDoc(doc(server, "users", OWNER))).exists()).toBe(false);
    expect((await getDoc(doc(server, "ga4OAuthStates", "state-1"))).exists()).toBe(false);
    expect((await getDoc(doc(stranger, "analyses", "theirs"))).exists()).toBe(true);
    expect(result.deleted).toMatchObject({ analyses: 1, funnelRuns: 1, monitoringSchedule: 1, users: 1, subscriptions: 1, ga4OAuthStates: 1 });
  });

  it.each(["analyses", "actionItems", "scanJobs", "siteSettings", "monitoringAlerts", "funnelRuns"])(
    "still doesn't let the owner delete from %s",
    async (name) => {
      expect(await allowed(deleteDoc(doc(owner, name, `${name}-1`)))).toBe(false);
    },
  );

  it.each(["analyses", "actionItems", "scanJobs", "siteSettings", "monitoringAlerts", "sharedReports", "funnels", "funnelRuns"])(
    "doesn't let another user delete from %s",
    async (name) => {
      expect(await allowed(deleteDoc(doc(stranger, name, `${name}-1`)))).toBe(false);
    },
  );

  it("doesn't let another user delete the owner's profile", async () => {
    expect(await allowed(deleteDoc(doc(stranger, "users", OWNER)))).toBe(false);
  });

  it("doesn't let another user list the owner's shared reports or scan jobs", async () => {
    expect(await allowed(getDocs(query(collection(stranger, "sharedReports"), where("userId", "==", OWNER))))).toBe(false);
    expect(await allowed(getDocs(query(collection(stranger, "scanJobs"), where("userId", "==", OWNER))))).toBe(false);
  });
});

describe.skipIf(!HOST)("firestore.rules (emulator): site limits", () => {
  let server, owner, stranger;

  beforeEach(async () => {
    await fetch(`http://${HOST}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: "DELETE" });
    server ??= dbAs({ sub: "server-uid", email: SERVER_EMAIL });
    owner ??= dbAs({ sub: OWNER, email: "owner@example.com" });
    stranger ??= dbAs({ sub: STRANGER, email: "stranger@example.com" });
    await setDoc(doc(server, "siteRegistry", OWNER), { userId: OWNER, sites: [{ domain: "shop.example" }], removed: [] });
    await setDoc(doc(server, "extraSites", OWNER), { userId: OWNER, status: "active", quantity: 2 });
    await setDoc(doc(owner, "siteSettings", `${OWNER}_shop.example`), { userId: OWNER, domain: "shop.example", monitoringEnabled: true });
  });

  it("lets the server user read and write the registry and the add-on", async () => {
    expect(await allowed(getDoc(doc(server, "siteRegistry", OWNER)))).toBe(true);
    expect(await allowed(setDoc(doc(server, "siteRegistry", OWNER), { userId: OWNER, sites: [], removed: [] }))).toBe(true);
    expect(await allowed(getDoc(doc(server, "extraSites", OWNER)))).toBe(true);
    expect(await allowed(setDoc(doc(server, "extraSites", OWNER), { quantity: 3 }, { merge: true }))).toBe(true);
  });

  it.each(["siteRegistry", "extraSites"])("doesn't let the owner read, write or delete %s", async (name) => {
    expect(await allowed(getDoc(doc(owner, name, OWNER)))).toBe(false);
    expect(await allowed(setDoc(doc(owner, name, OWNER), { userId: OWNER, sites: [], quantity: 99 }))).toBe(false);
    expect(await allowed(deleteDoc(doc(owner, name, OWNER)))).toBe(false);
  });

  it.each(["siteRegistry", "extraSites"])("doesn't let another user read %s", async (name) => {
    expect(await allowed(getDoc(doc(stranger, name, OWNER)))).toBe(false);
  });

  it("lets the server user switch a removed site's monitoring off, and nothing else", async () => {
    const ref = (db) => doc(db, "siteSettings", `${OWNER}_shop.example`);
    expect(await allowed(updateDoc(ref(server), { monitoringEnabled: false }))).toBe(true);
    expect(await allowed(updateDoc(ref(server), { monthlyTraffic: 1 }))).toBe(false);
    expect(await allowed(updateDoc(ref(server), { userId: STRANGER }))).toBe(false);
  });
});
