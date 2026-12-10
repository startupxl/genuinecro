import { collection, getDocs } from "firebase/firestore";
import { db } from "@/integrations/firebase/client";

export interface LiveBenchmarkStats {
  accountAvg: number;
  topQuartile: number;
  sampleCount: number;
}

// Samples may be bare numbers or { score, ... } objects. Older samples were
// recorded with the AI's full category-score object, so reads accept both.
function toSampleScore(value: unknown): number | null {
  const score = typeof value === "number" ? value : (value as { score?: unknown } | null)?.score;
  return typeof score === "number" && Number.isFinite(score) ? score : null;
}

export async function getLiveBenchmarks(): Promise<Record<string, LiveBenchmarkStats>> {
  let snapshot;
  try {
    snapshot = await getDocs(collection(db, "benchmarks"));
  } catch (err) {
    console.error("Failed to load live benchmarks, showing scores without comparisons:", err);
    return {};
  }

  const result: Record<string, LiveBenchmarkStats> = {};
  for (const doc of snapshot.docs) {
    const rawSamples = (doc.data() as { samples?: unknown[] }).samples ?? [];
    const samples = rawSamples.map(toSampleScore).filter((n): n is number => n !== null);
    if (samples.length === 0) continue;

    const sorted = samples.sort((a, b) => a - b);
    const accountAvg = Math.round(sorted.reduce((sum, n) => sum + n, 0) / sorted.length);
    const topQuartileIndex = Math.round((sorted.length - 1) * 0.75);

    result[doc.id] = { accountAvg, topQuartile: sorted[topQuartileIndex], sampleCount: sorted.length };
  }

  return result;
}
