import { useRef, useState, type DragEvent } from "react";
import { AUDIT_COSTS, audits } from "@/lib/auditCosts";
import { Upload, RefreshCw, ArrowUp, ArrowDown, X, Figma, ExternalLink } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/hooks/useAuth";
import type { useUsageTracking } from "@/hooks/useUsageTracking";
import { analyzeAppFlow, importFigmaFlow } from "@/lib/api/appAudit";
import { createActionItems } from "@/lib/firebase/actionItems";
import { downscaleImage } from "@/lib/imageDownscale";
import { extractCategoryScores, type AnalysisResult } from "@/lib/mockData";

export const MAX_FLOW_STEPS = 8;
const MIN_FLOW_STEPS = 2;
// A flow costs one audit per screen (server/routes/appAudit.js flowAuditCost).
export const flowAuditCost = (screens: number) => screens * AUDIT_COSTS.appScreen;

interface DraftStep {
  key: string;
  label: string;
  imageDataUrl: string;
}

interface FlowAuditFormProps {
  /** Audits left this period (the page already tracks usage). */
  auditsLeft: number;
  trackAnalysis: ReturnType<typeof useUsageTracking>["trackAnalysis"];
  onComplete: (result: AnalysisResult, analysisId?: string) => void;
}

let keySeq = 0;
const nextKey = () => `step-${++keySeq}`;

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(new Error("Couldn't read that file"));
    reader.readAsDataURL(file);
  });
}

// Shrinks a frame so 8 of them fit in one request; keeps the original if the
// browser can't decode it (the server validates it either way).
async function prepareImage(dataUrl: string): Promise<string> {
  try {
    return await downscaleImage(dataUrl);
  } catch {
    return dataUrl;
  }
}

const stripExtension = (name: string) => name.replace(/\.[a-z0-9]+$/i, "");

const FlowAuditForm = ({ auditsLeft, trackAnalysis, onComplete }: FlowAuditFormProps) => {
  const { user } = useAuth();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [steps, setSteps] = useState<DraftStep[]>([]);
  // Latest steps for async adds (file reads, imports) that finish after a render.
  const stepsRef = useRef<DraftStep[]>([]);
  stepsRef.current = steps;
  const [flowName, setFlowName] = useState("");
  const [context, setContext] = useState("");
  const [dragActive, setDragActive] = useState(false);
  const [running, setRunning] = useState(false);
  // Live-app screenshots get A/B test ideas; design frames get fixes to make before building.
  const [source, setSource] = useState<"live" | "design">("live");

  const [figmaUrl, setFigmaUrl] = useState("");
  // The token lives only in this component's state for the one import call.
  const [figmaToken, setFigmaToken] = useState("");
  const [importing, setImporting] = useState(false);
  const [importNote, setImportNote] = useState<string | null>(null);

  const cost = flowAuditCost(Math.max(steps.length, MIN_FLOW_STEPS));
  const enoughAudits = auditsLeft >= cost;
  const canRun = steps.length >= MIN_FLOW_STEPS && flowName.trim().length > 0 && enoughAudits && !running && !importing;

  const addSteps = (incoming: DraftStep[]) => {
    const room = Math.max(MAX_FLOW_STEPS - stepsRef.current.length, 0);
    if (incoming.length > room) {
      toast.error(`A flow can have up to ${MAX_FLOW_STEPS} screens, so only the first ${room} were added.`);
    }
    const next = [...stepsRef.current, ...incoming.slice(0, room)];
    stepsRef.current = next;
    setSteps(next);
  };

  const handleFiles = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList);
    const images = files.filter((f) => f.type.startsWith("image/"));
    if (images.length < files.length) toast.error("Only image files (PNG, JPG, WebP) can be added.");
    try {
      const prepared = await Promise.all(
        images.map(async (file) => ({
          key: nextKey(),
          label: stripExtension(file.name),
          imageDataUrl: await prepareImage(await readFileAsDataUrl(file)),
        })),
      );
      addSteps(prepared);
    } catch (err) {
      toast.error("Couldn't read one of those files", { description: err instanceof Error ? err.message : "Please try again." });
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragActive(false);
    if (e.dataTransfer.files?.length) handleFiles(e.dataTransfer.files);
  };

  const move = (index: number, delta: number) => {
    setSteps((current) => {
      const target = index + delta;
      if (target < 0 || target >= current.length) return current;
      const next = [...current];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  };

  const rename = (index: number, label: string) =>
    setSteps((current) => current.map((s, i) => (i === index ? { ...s, label } : s)));

  const remove = (index: number) => setSteps((current) => current.filter((_, i) => i !== index));

  const handleImport = async () => {
    if (!figmaUrl.trim() || !figmaToken.trim()) return;
    setImporting(true);
    setImportNote(null);
    try {
      const imported = await importFigmaFlow(figmaUrl.trim(), figmaToken.trim());
      setFigmaToken("");
      const prepared = await Promise.all(
        imported.frames.map(async (f) => ({ key: nextKey(), label: f.name, imageDataUrl: await prepareImage(f.imageDataUrl) })),
      );
      addSteps(prepared);
      setSource("design");
      const notes: string[] = [];
      if (imported.orderSource === "canvas") {
        notes.push("No prototype links were found, so the screens are in canvas order. Check the order before running.");
      }
      if (imported.totalFrames > imported.frames.length) {
        notes.push(
          `Imported ${imported.frames.length} of ${imported.totalFrames} frames on that page. To audit a different part, link to the frame the flow starts on.`,
        );
      }
      setImportNote(notes.join(" ") || null);
    } catch (err) {
      toast.error("Figma import failed", { description: err instanceof Error ? err.message : "Please try again." });
    } finally {
      setImporting(false);
    }
  };

  const handleRun = async () => {
    if (!user || !canRun) return;
    setRunning(true);
    try {
      const name = flowName.trim();
      const result = await analyzeAppFlow({
        flowName: name,
        context: context.trim() || undefined,
        source,
        steps: steps.map((s, i) => ({ label: s.label.trim() || `Screen ${i + 1}`, imageDataUrl: s.imageDataUrl })),
      });

      const id = await trackAnalysis(
        name,
        "app-flow",
        "desktop",
        result.conversionScore ?? result.benchmark.overallScore,
        extractCategoryScores(result.benchmark),
        undefined,
        undefined,
        flowAuditCost(steps.length) - 1,
      );
      // Each finding's screenshotUrl is its frame's saved-file path, not image data.
      await createActionItems(user.uid, name, "app-flow", result.frictionPoints);
      onComplete(result, id ?? undefined);
    } catch (err) {
      toast.error("Flow audit failed", { description: err instanceof Error ? err.message : "Please try again." });
    } finally {
      setRunning(false);
    }
  };

  const busy = running || importing;

  return (
    <div>
      <p className="text-sm text-muted-foreground mb-5">
        Add the screens of one flow in order, from your live app or a Figma design (onboarding, checkout, an upgrade path), and
        get each screen reviewed plus the journey between them: drop-off risk, dead ends, missing back paths, inconsistent
        patterns and steps you could cut. Live-app flows also get an A/B test idea for each finding.
      </p>

      <div className="grid gap-3 md:grid-cols-2">
        <div
          onDragOver={(e) => { e.preventDefault(); setDragActive(true); }}
          onDragLeave={() => setDragActive(false)}
          onDrop={handleDrop}
          onClick={() => fileInputRef.current?.click()}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") fileInputRef.current?.click(); }}
          className={`rounded-lg border-2 border-dashed p-6 flex flex-col items-center justify-center gap-2 cursor-pointer transition-colors text-center ${
            dragActive ? "border-primary bg-primary/5" : "border-border hover:border-primary/40"
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            aria-label="Upload flow screens"
            onChange={(e) => { if (e.target.files?.length) handleFiles(e.target.files); e.target.value = ""; }}
          />
          <Upload className="h-6 w-6 text-muted-foreground" />
          <p className="text-sm text-foreground">Drop screens here, or click to browse</p>
          <p className="text-xs text-muted-foreground">2 to {MAX_FLOW_STEPS} images, PNG, JPG or WebP. Exported Figma frames work well.</p>
        </div>

        <div className="rounded-lg border border-border p-4">
          <p className="flex items-center gap-1.5 text-[13px] font-medium text-foreground mb-2">
            <Figma className="h-3.5 w-3.5" aria-hidden /> Import from Figma
          </p>
          <label htmlFor="figma-url" className="sr-only">Figma link</label>
          <input
            id="figma-url"
            type="url"
            value={figmaUrl}
            onChange={(e) => setFigmaUrl(e.target.value)}
            placeholder="Link to a Figma file, frame or prototype"
            className="field w-full mb-2"
            disabled={busy}
          />
          <label htmlFor="figma-token" className="sr-only">Figma personal access token</label>
          <input
            id="figma-token"
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={figmaToken}
            onChange={(e) => setFigmaToken(e.target.value)}
            placeholder="Personal access token"
            className="field w-full"
            disabled={busy}
          />
          <p className="text-[11px] text-muted-foreground mt-1.5 leading-snug">
            Create one in Figma under Settings → Security with the <span className="font-medium">File content: read</span> scope.
            It's used for this import only and never saved.{" "}
            <a
              href="https://help.figma.com/hc/en-us/articles/8085703771159-Manage-personal-access-tokens"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-0.5 underline underline-offset-2"
            >
              How <ExternalLink className="h-2.5 w-2.5" aria-hidden />
            </a>
          </p>
          <button
            type="button"
            onClick={handleImport}
            disabled={busy || !figmaUrl.trim() || !figmaToken.trim()}
            className="mt-2.5 flex items-center gap-1.5 h-8 px-3 rounded-lg border border-border text-[13px] font-medium text-foreground hover:bg-secondary transition-colors disabled:opacity-50"
          >
            {importing ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : null}
            {importing ? "Importing…" : "Import frames"}
          </button>
        </div>
      </div>

      {importNote && <p className="text-xs text-muted-foreground mt-3">{importNote}</p>}

      <div className="mt-5">
        <div className="flex items-baseline justify-between mb-2">
          <h2 className="text-[13px] font-medium text-foreground">Screens, in order</h2>
          <span className="text-xs text-muted-foreground tabular-nums">{steps.length} of {MAX_FLOW_STEPS}</span>
        </div>
        <ol aria-label="Flow screens to audit" className="space-y-2">
          {steps.map((s, i) => (
            <li key={s.key} className="flex items-center gap-3 rounded-lg border border-border p-2">
              <span className="w-6 text-center text-xs font-medium text-muted-foreground tabular-nums">{i + 1}</span>
              <img src={s.imageDataUrl} alt={`Screen ${i + 1} preview`} className="h-14 w-20 rounded border border-border object-cover object-top bg-secondary" />
              <input
                type="text"
                value={s.label}
                onChange={(e) => rename(i, e.target.value)}
                aria-label={`Step ${i + 1} name`}
                className="field flex-1 min-w-0"
                disabled={busy}
              />
              <div className="flex items-center gap-0.5">
                <button type="button" onClick={() => move(i, -1)} disabled={busy || i === 0} aria-label={`Move step ${i + 1} up`} className="p-1.5 rounded hover:bg-secondary disabled:opacity-30">
                  <ArrowUp className="h-3.5 w-3.5" />
                </button>
                <button type="button" onClick={() => move(i, 1)} disabled={busy || i === steps.length - 1} aria-label={`Move step ${i + 1} down`} className="p-1.5 rounded hover:bg-secondary disabled:opacity-30">
                  <ArrowDown className="h-3.5 w-3.5" />
                </button>
                <button type="button" onClick={() => remove(i)} disabled={busy} aria-label={`Remove step ${i + 1}`} className="p-1.5 rounded text-muted-foreground hover:text-friction-high hover:bg-secondary disabled:opacity-30">
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </li>
          ))}
        </ol>
        {steps.length === 0 && (
          <p className="text-xs text-muted-foreground rounded-lg border border-dashed border-border p-4 text-center">
            No screens yet. Upload them or import a Figma flow above.
          </p>
        )}
      </div>

      <div className="mt-5 space-y-3">
        <fieldset>
          <legend className="text-[13px] font-medium text-foreground mb-1.5">These screens are</legend>
          <div className="flex flex-wrap gap-2">
            {([
              { id: "live", label: "Live app", hint: "Screenshots of the real product. Findings come with A/B test ideas." },
              { id: "design", label: "Figma design", hint: "Design frames. Findings are fixes to make before it's built." },
            ] as const).map((opt) => (
              <label
                key={opt.id}
                className={`flex-1 min-w-[14rem] cursor-pointer rounded-lg border p-2.5 transition-colors ${
                  source === opt.id ? "border-primary bg-primary/5" : "border-border hover:border-primary/40"
                }`}
              >
                <span className="flex items-center gap-2 text-[13px] font-medium text-foreground">
                  <input
                    type="radio"
                    name="flow-source"
                    value={opt.id}
                    checked={source === opt.id}
                    onChange={() => setSource(opt.id)}
                    disabled={running}
                    className="accent-[hsl(var(--primary))]"
                  />
                  {opt.label}
                </span>
                <span className="block text-[11px] text-muted-foreground mt-0.5 pl-5">{opt.hint}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <div>
          <label htmlFor="flow-name" className="text-[13px] font-medium text-foreground block mb-1.5">Flow name</label>
          <input
            id="flow-name"
            type="text"
            value={flowName}
            onChange={(e) => setFlowName(e.target.value)}
            placeholder="e.g. New user onboarding, or Upgrade to Pro"
            className="field w-full"
            disabled={running}
          />
        </div>
        <div>
          <label htmlFor="flow-goal" className="text-[13px] font-medium text-foreground block mb-1.5">What should this flow let the user do? (optional)</label>
          <textarea
            id="flow-goal"
            value={context}
            onChange={(e) => setContext(e.target.value)}
            placeholder="e.g. Sign up and create their first project"
            rows={2}
            className="field w-full resize-none"
            disabled={running}
          />
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button
          onClick={handleRun}
          disabled={!canRun}
          className="flex items-center gap-1.5 h-9 px-4 rounded-lg bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary-hover transition-colors active:translate-y-px disabled:opacity-50"
        >
          {running ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : null}
          {running ? "Auditing the flow…" : "Run flow audit"}
        </button>
        <span className="text-xs text-muted-foreground">
          {enoughAudits
            ? `Costs ${audits(cost)}, one per screen. Takes up to 2 minutes.`
            : `Costs ${audits(cost)}, one per screen, and you have ${audits(Math.max(auditsLeft, 0))} left.`}
        </span>
      </div>
    </div>
  );
};

export default FlowAuditForm;
