import { useEffect, useState } from "react";
import { getRecentAnalyses, groupAnalysesByDomain } from "@/lib/firebase/analyses";
import { getActiveActionItems } from "@/lib/firebase/actionItems";
import { buildNavSummary, type NavSummary } from "@/lib/navSummary";

// Every page mounts its own AppShell, so the nav remounts on each route change.
// Keep the last result briefly so moving between pages doesn't refetch.
const CACHE_MS = 30_000;
let cache: { uid: string; at: number; value: NavSummary } | null = null;
let inflight: { uid: string; promise: Promise<NavSummary | null> } | null = null;

export function resetNavSummaryCache() {
  cache = null;
  inflight = null;
}

function cached(uid: string): NavSummary | null {
  return cache && cache.uid === uid && Date.now() - cache.at < CACHE_MS ? cache.value : null;
}

function load(uid: string): Promise<NavSummary | null> {
  if (inflight?.uid === uid) return inflight.promise;
  const promise = Promise.all([getRecentAnalyses(uid), getActiveActionItems(uid).catch(() => [])])
    .then(([analyses, items]) => {
      const value = buildNavSummary(groupAnalysesByDomain(analyses), items);
      cache = { uid, at: Date.now(), value };
      return value;
    })
    .catch(() => null)
    .finally(() => {
      if (inflight?.promise === promise) inflight = null;
    });
  inflight = { uid, promise };
  return promise;
}

export function useNavSummary(uid: string | undefined): NavSummary | null {
  const [summary, setSummary] = useState<NavSummary | null>(() => (uid ? cached(uid) : null));

  useEffect(() => {
    if (!uid) {
      setSummary(null);
      return;
    }
    const hit = cached(uid);
    if (hit) {
      setSummary(hit);
      return;
    }
    let alive = true;
    load(uid).then((value) => {
      if (alive) setSummary(value);
    });
    return () => {
      alive = false;
    };
  }, [uid]);

  return summary;
}
