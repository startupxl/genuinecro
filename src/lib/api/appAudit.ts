import type { AnalysisResult } from "@/lib/mockData";
import { apiFetch, readJson } from "./apiFetch";

export interface AppAuditInput {
  imageDataUrl: string;
  screenLabel: string;
  context?: string;
}

export async function analyzeAppScreen(input: AppAuditInput): Promise<AnalysisResult> {
  const response = await apiFetch("/api/app-audit/analyze", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });

  const data = await response.json();

  if (!response.ok || !data?.success) {
    throw new Error(data?.error || "App audit failed");
  }

  return data.data as AnalysisResult;
}

export interface AppFlowInput {
  flowName: string;
  context?: string;
  /** Design frames (e.g. Figma) or screenshots of the live app. */
  source?: "design" | "live";
  steps: { label: string; imageDataUrl: string }[];
}

export async function analyzeAppFlow(input: AppFlowInput): Promise<AnalysisResult> {
  const response = await apiFetch("/api/app-audit/flow", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  const data = await readJson(response, "The flow audit took too long to finish. Try again, or try fewer screens.");
  if (!response.ok || !data?.success) {
    throw new Error(data?.error || "Flow audit failed");
  }
  return data.data as AnalysisResult;
}

export interface FigmaFrame {
  id: string;
  name: string;
  imageDataUrl: string;
}

export interface FigmaFlowImport {
  frames: FigmaFrame[];
  orderSource: "prototype" | "canvas";
  totalFrames: number;
}

// The personal access token goes only in a header: never in the URL or body,
// and never stored. The server uses it for this one request.
export async function importFigmaFlow(url: string, token: string): Promise<FigmaFlowImport> {
  const response = await apiFetch("/api/app-audit/figma-import", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Figma-Token": token },
    body: JSON.stringify({ url }),
  });
  const data = await readJson(response, "Figma took too long to respond. Try again, or upload the frames instead.");
  if (!response.ok || !data?.success) {
    throw new Error(data?.error || "Figma import failed");
  }
  return data.data as FigmaFlowImport;
}
