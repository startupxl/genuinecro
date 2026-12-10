import { describe, it, expect, vi, beforeEach } from "vitest";

const collectionMock = vi.fn((..._args: unknown[]) => ({ __collection: true }));
const addDocMock = vi.fn();
const queryMock = vi.fn((...args: unknown[]) => ({ __query: args }));
const whereMock = vi.fn((...args: unknown[]) => ({ __where: args }));
const orderByMock = vi.fn((..._args: unknown[]) => ({ __orderBy: true }));
const limitMock = vi.fn((..._args: unknown[]) => ({ __limit: true }));
const getDocsMock = vi.fn();
const getCountFromServerMock = vi.fn();
const getAggregateFromServerMock = vi.fn();
const docMock = vi.fn((...args: unknown[]) => ({ __doc: args }));
const getDocMock = vi.fn();

vi.mock("firebase/firestore", () => ({
  collection: (...args: unknown[]) => collectionMock(...args),
  addDoc: (...args: unknown[]) => addDocMock(...args),
  query: (...args: unknown[]) => queryMock(...args),
  where: (...args: unknown[]) => whereMock(...args),
  orderBy: (...args: unknown[]) => orderByMock(...args),
  limit: (...args: unknown[]) => limitMock(...args),
  getDocs: (...args: unknown[]) => getDocsMock(...args),
  getCountFromServer: (...args: unknown[]) => getCountFromServerMock(...args),
  getAggregateFromServer: (...args: unknown[]) => getAggregateFromServerMock(...args),
  count: () => ({ __count: true }),
  sum: (field: string) => ({ __sum: field }),
  doc: (...args: unknown[]) => docMock(...args),
  getDoc: (...args: unknown[]) => getDocMock(...args),
  serverTimestamp: () => "server-timestamp",
  Timestamp: { fromDate: (d: Date) => ({ __timestamp: d.toISOString() }) },
}));

vi.mock("@/integrations/firebase/client", () => ({ db: {} }));

import { recordAnalysis, countAnalysesSince, getRecentAnalyses, groupAnalysesByDomain, getAnalysisById } from "./analyses";

describe("firebase analyses module", () => {
  beforeEach(() => {
    addDocMock.mockReset();
    getCountFromServerMock.mockReset();
    getAggregateFromServerMock.mockReset();
    getDocsMock.mockReset();
  });

  it("records an analysis with a server timestamp", async () => {
    addDocMock.mockResolvedValue({ id: "doc-1" });
    await recordAnalysis({ userId: "uid-1", url: "https://example.com", analysisType: "homepage", device: "desktop", conversionScore: 72 });
    expect(addDocMock).toHaveBeenCalledWith(
      { __collection: true },
      expect.objectContaining({
        userId: "uid-1",
        url: "https://example.com",
        analysisType: "homepage",
        device: "desktop",
        conversionScore: 72,
        createdAt: "server-timestamp",
      })
    );
  });

  it("returns the new doc's id", async () => {
    addDocMock.mockResolvedValue({ id: "doc-1" });
    const id = await recordAnalysis({ userId: "uid-1", url: "https://example.com", analysisType: "homepage", device: "desktop", conversionScore: 72 });
    expect(id).toBe("doc-1");
  });

  it("records categoryScores when provided", async () => {
    addDocMock.mockResolvedValue({ id: "doc-1" });
    await recordAnalysis({
      userId: "uid-1",
      url: "https://example.com",
      analysisType: "homepage",
      device: "desktop",
      conversionScore: 72,
      categoryScores: { "content-hierarchy": 65, navigation: 60 },
    });
    expect(addDocMock).toHaveBeenCalledWith(
      { __collection: true },
      expect.objectContaining({ categoryScores: { "content-hierarchy": 65, navigation: 60 } })
    );
  });

  it("records technicalScore when provided", async () => {
    addDocMock.mockResolvedValue({ id: "doc-1" });
    await recordAnalysis({
      userId: "uid-1",
      url: "https://example.com",
      analysisType: "homepage",
      device: "desktop",
      conversionScore: 72,
      technicalScore: 55,
    });
    expect(addDocMock).toHaveBeenCalledWith(
      { __collection: true },
      expect.objectContaining({ technicalScore: 55 })
    );
  });

  it("records conversionGoal when provided", async () => {
    addDocMock.mockResolvedValue({ id: "doc-1" });
    await recordAnalysis({
      userId: "uid-1",
      url: "https://example.com",
      analysisType: "homepage",
      device: "desktop",
      conversionScore: 72,
      conversionGoal: { type: "lead_form", isMacro: false },
    });
    expect(addDocMock).toHaveBeenCalledWith(
      { __collection: true },
      expect.objectContaining({ conversionGoal: { type: "lead_form", isMacro: false } })
    );
  });

  it("never writes an explicit undefined field (Firestore rejects/hangs on those) when optional fields are omitted", async () => {
    addDocMock.mockResolvedValue({ id: "doc-1" });
    await recordAnalysis({
      userId: "uid-1",
      url: "https://example.com",
      analysisType: "homepage",
      device: "desktop",
      conversionScore: 72,
      technicalScore: undefined,
      categoryScores: undefined,
    });

    const writtenData = addDocMock.mock.calls[0][1];
    expect("technicalScore" in writtenData).toBe(false);
    expect("categoryScores" in writtenData).toBe(false);
  });

  it("counts analyses for a user since a given date", async () => {
    getAggregateFromServerMock.mockResolvedValue({ data: () => ({ n: 7, extra: 0 }) });
    const count = await countAnalysesSince("uid-1", new Date("2026-06-01T00:00:00.000Z"));
    expect(count).toBe(7);
    expect(whereMock).toHaveBeenCalledWith("userId", "==", "uid-1");
  });

  it("adds each analysis's extra audit cost, so a 2-audit flow counts as 2", async () => {
    getAggregateFromServerMock.mockResolvedValue({ data: () => ({ n: 7, extra: 3 }) });
    expect(await countAnalysesSince("uid-1", new Date())).toBe(10);
    expect(getAggregateFromServerMock.mock.calls[0][1]).toEqual({ n: { __count: true }, extra: { __sum: "extraAuditCost" } });
  });

  it("falls back to a plain count if the aggregate query fails", async () => {
    getAggregateFromServerMock.mockRejectedValue(new Error("FAILED_PRECONDITION"));
    getCountFromServerMock.mockResolvedValue({ data: () => ({ count: 4 }) });
    expect(await countAnalysesSince("uid-1", new Date())).toBe(4);
  });

  it("stores extraAuditCost on a flow's analysis record", async () => {
    addDocMock.mockResolvedValue({ id: "doc-9" });
    await recordAnalysis({ userId: "uid-1", url: "Onboarding", analysisType: "app-flow", device: "desktop", conversionScore: 50, extraAuditCost: 1 });
    expect(addDocMock.mock.calls[0][1]).toMatchObject({ analysisType: "app-flow", extraAuditCost: 1 });
  });
});

describe("getRecentAnalyses", () => {
  it("maps Firestore docs into AnalysisRecord objects", async () => {
    getDocsMock.mockResolvedValue({
      docs: [
        {
          id: "doc-1",
          data: () => ({
            url: "https://a.example.com",
            analysisType: "homepage",
            device: "desktop",
            conversionScore: 72,
            createdAt: { toDate: () => new Date("2026-06-01T00:00:00.000Z") },
          }),
        },
      ],
    });

    const records = await getRecentAnalyses("uid-1");

    expect(records).toEqual([
      {
        id: "doc-1",
        url: "https://a.example.com",
        analysisType: "homepage",
        device: "desktop",
        conversionScore: 72,
        createdAt: "2026-06-01T00:00:00.000Z",
        categoryScores: undefined,
        technicalScore: undefined,
      },
    ]);
  });

  it("passes through categoryScores when present on the document", async () => {
    getDocsMock.mockResolvedValue({
      docs: [
        {
          id: "doc-1",
          data: () => ({
            url: "https://a.example.com",
            analysisType: "homepage",
            device: "desktop",
            conversionScore: 72,
            createdAt: { toDate: () => new Date("2026-06-01T00:00:00.000Z") },
            categoryScores: { "content-hierarchy": 65, navigation: 60 },
          }),
        },
      ],
    });

    const records = await getRecentAnalyses("uid-1");

    expect(records[0].categoryScores).toEqual({ "content-hierarchy": 65, navigation: 60 });
  });

  it("passes through technicalScore when present on the document", async () => {
    getDocsMock.mockResolvedValue({
      docs: [
        {
          id: "doc-1",
          data: () => ({
            url: "https://a.example.com",
            analysisType: "homepage",
            device: "desktop",
            conversionScore: 72,
            createdAt: { toDate: () => new Date("2026-06-01T00:00:00.000Z") },
            technicalScore: 55,
          }),
        },
      ],
    });

    const records = await getRecentAnalyses("uid-1");

    expect(records[0].technicalScore).toBe(55);
  });

  it("passes through conversionGoal when present on the document", async () => {
    getDocsMock.mockResolvedValue({
      docs: [
        {
          id: "doc-1",
          data: () => ({
            url: "https://a.example.com",
            analysisType: "homepage",
            device: "desktop",
            conversionScore: 72,
            createdAt: { toDate: () => new Date("2026-06-01T00:00:00.000Z") },
            conversionGoal: { type: "purchase", isMacro: true },
          }),
        },
      ],
    });

    const records = await getRecentAnalyses("uid-1");

    expect(records[0].conversionGoal).toEqual({ type: "purchase", isMacro: true });
  });

  it("leaves conversionGoal undefined for older records that predate this field", async () => {
    getDocsMock.mockResolvedValue({
      docs: [
        {
          id: "doc-1",
          data: () => ({
            url: "https://a.example.com",
            analysisType: "homepage",
            device: "desktop",
            conversionScore: 72,
            createdAt: { toDate: () => new Date("2026-06-01T00:00:00.000Z") },
          }),
        },
      ],
    });

    const records = await getRecentAnalyses("uid-1");

    expect(records[0].conversionGoal).toBeUndefined();
  });
});

describe("groupAnalysesByDomain", () => {
  it("groups analyses by hostname and strips a leading www.", () => {
    const summaries = groupAnalysesByDomain([
      { url: "https://www.example.com/checkout", analysisType: "checkout", device: "desktop", conversionScore: 60, createdAt: "2026-06-01T00:00:00.000Z" },
      { url: "https://example.com", analysisType: "homepage", device: "desktop", conversionScore: 50, createdAt: "2026-05-01T00:00:00.000Z" },
    ]);

    expect(summaries).toHaveLength(1);
    expect(summaries[0].domain).toBe("example.com");
    expect(summaries[0].analysisCount).toBe(2);
  });

  it("computes the latest score, previous score, and delta from the two most recent analyses", () => {
    const summaries = groupAnalysesByDomain([
      { url: "https://example.com", analysisType: "homepage", device: "desktop", conversionScore: 70, createdAt: "2026-06-01T00:00:00.000Z" },
      { url: "https://example.com", analysisType: "homepage", device: "desktop", conversionScore: 55, createdAt: "2026-05-01T00:00:00.000Z" },
    ]);

    expect(summaries[0].latestScore).toBe(70);
    expect(summaries[0].previousScore).toBe(55);
    expect(summaries[0].scoreDelta).toBe(15);
  });

  it("leaves previousScore and scoreDelta null when there's only one analysis for a domain", () => {
    const summaries = groupAnalysesByDomain([
      { url: "https://example.com", analysisType: "homepage", device: "desktop", conversionScore: 70, createdAt: "2026-06-01T00:00:00.000Z" },
    ]);

    expect(summaries[0].previousScore).toBeNull();
    expect(summaries[0].scoreDelta).toBeNull();
  });

  it("sorts sites by most recently analyzed first", () => {
    const summaries = groupAnalysesByDomain([
      { url: "https://older.example.com", analysisType: "homepage", device: "desktop", conversionScore: 70, createdAt: "2026-05-01T00:00:00.000Z" },
      { url: "https://newer.example.com", analysisType: "homepage", device: "desktop", conversionScore: 70, createdAt: "2026-06-01T00:00:00.000Z" },
    ]);

    expect(summaries.map((s) => s.domain)).toEqual(["newer.example.com", "older.example.com"]);
  });

  it("excludes technical audits from the domain's score trend", () => {
    const summaries = groupAnalysesByDomain([
      { url: "https://example.com", analysisType: "homepage", device: "desktop", conversionScore: 70, createdAt: "2026-06-01T00:00:00.000Z" },
      { url: "https://example.com", analysisType: "technical", device: "desktop", conversionScore: 40, createdAt: "2026-06-02T00:00:00.000Z" },
    ]);

    expect(summaries).toHaveLength(1);
    expect(summaries[0].latestScore).toBe(70);
    expect(summaries[0].analysisCount).toBe(1);
  });
});

describe("getAnalysisById", () => {
  beforeEach(() => {
    getDocMock.mockReset();
  });

  it("returns the analysis record with its id when the doc exists", async () => {
    getDocMock.mockResolvedValue({
      exists: () => true,
      id: "doc-1",
      data: () => ({
        url: "https://a.example.com",
        analysisType: "homepage",
        device: "desktop",
        conversionScore: 72,
        createdAt: { toDate: () => new Date("2026-06-01T00:00:00.000Z") },
        categoryScores: { navigation: 60 },
      }),
    });

    const record = await getAnalysisById("doc-1");

    expect(record).toEqual({
      id: "doc-1",
      url: "https://a.example.com",
      analysisType: "homepage",
      device: "desktop",
      conversionScore: 72,
      createdAt: "2026-06-01T00:00:00.000Z",
      categoryScores: { navigation: 60 },
    });
  });

  it("returns null when the doc doesn't exist", async () => {
    getDocMock.mockResolvedValue({ exists: () => false });

    const record = await getAnalysisById("missing-doc");

    expect(record).toBeNull();
  });
});
