import { doc, runTransaction } from "firebase/firestore";
import { serverDb, ensureServerSignedIn } from "../firebaseServerAuth.js";

const MAX_SAMPLES = 200;

// A category score may arrive as a bare number or as the AI's
// { score, passed, total, ... } object. Older samples were stored in the object
// form, so reads accept both. Anything without a finite score returns null.
export function toSampleScore(value) {
  const score = typeof value === "number" ? value : value?.score;
  return typeof score === "number" && Number.isFinite(score) ? score : null;
}

export function computeBenchmarkStats(samples) {
  const scores = (samples || []).map(toSampleScore).filter((n) => n !== null);
  if (scores.length === 0) return null;

  const sorted = scores.sort((a, b) => a - b);
  const accountAvg = Math.round(sorted.reduce((sum, n) => sum + n, 0) / sorted.length);
  const topQuartileIndex = Math.round((sorted.length - 1) * 0.75);

  return { accountAvg, topQuartile: sorted[topQuartileIndex], sampleCount: sorted.length };
}

export async function recordCategoryScores(categoryScores) {
  await ensureServerSignedIn();

  const entries = Object.entries(categoryScores)
    .map(([category, value]) => [category, toSampleScore(value)])
    .filter(([, score]) => score !== null);
  if (entries.length === 0) return;

  await Promise.all(
    entries.map(([category, score]) =>
      runTransaction(serverDb, async (tx) => {
        const ref = doc(serverDb, "benchmarks", category);
        const snap = await tx.get(ref);
        const existing = snap.exists() ? snap.data().samples || [] : [];
        const samples = [...existing, score].slice(-MAX_SAMPLES);
        tx.set(ref, { samples, updatedAt: new Date().toISOString() });
      })
    )
  );
}
