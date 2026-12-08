import { describe, it, expect, vi, beforeEach } from "vitest";

const collectionMock = vi.fn((..._args: unknown[]) => ({ __collection: true }));
const getDocsMock = vi.fn();

vi.mock("firebase/firestore", () => ({
  collection: (...args: unknown[]) => collectionMock(...args),
  getDocs: (...args: unknown[]) => getDocsMock(...args),
}));

vi.mock("@/integrations/firebase/client", () => ({ db: {} }));

import { getLiveBenchmarks } from "./benchmarks";

describe("getLiveBenchmarks", () => {
  beforeEach(() => {
    getDocsMock.mockReset();
  });

  it("maps each benchmarks doc to its category's live stats", async () => {
    getDocsMock.mockResolvedValue({
      docs: [
        { id: "navigation", data: () => ({ samples: [40, 50, 60, 70, 80, 90] }) },
        { id: "performance", data: () => ({ samples: [30, 40] }) },
      ],
    });

    const result = await getLiveBenchmarks();

    expect(result.navigation).toEqual({ accountAvg: 65, topQuartile: 80, sampleCount: 6 });
    expect(result.performance).toEqual({ accountAvg: 35, topQuartile: 40, sampleCount: 2 });
  });

  it("reads samples stored as { score, ... } objects (older records) instead of returning NaN", async () => {
    getDocsMock.mockResolvedValue({
      docs: [
        {
          id: "trust-credibility",
          data: () => ({
            samples: [
              { score: 40, passed: 6, total: 15, industryAvg: 55 },
              { score: 60, passed: 9, total: 15, industryAvg: 55 },
              50,
              { passed: 3, total: 15 },
              null,
            ],
          }),
        },
      ],
    });

    const result = await getLiveBenchmarks();

    expect(result["trust-credibility"]).toEqual({ accountAvg: 50, topQuartile: 60, sampleCount: 3 });
  });

  it("skips a category whose samples have no usable score", async () => {
    getDocsMock.mockResolvedValue({
      docs: [{ id: "navigation", data: () => ({ samples: [{ passed: 3 }, "x"] }) }],
    });

    const result = await getLiveBenchmarks();

    expect(result).toEqual({});
  });

  it("returns an empty object when there are no benchmark docs yet", async () => {
    getDocsMock.mockResolvedValue({ docs: [] });

    const result = await getLiveBenchmarks();

    expect(result).toEqual({});
  });

  it("returns an empty object instead of throwing when the read fails (e.g. rules not yet deployed)", async () => {
    getDocsMock.mockRejectedValue(new Error("Missing or insufficient permissions"));

    const result = await getLiveBenchmarks();

    expect(result).toEqual({});
  });
});
