"use client";

import {
  AlertTriangle,
  BrainCircuit,
  Check,
  CircleDashed,
  Loader2,
  MinusCircle,
  WifiOff,
  Globe2,
} from "lucide-react";

export type ProcessingStageStatus = "done" | "active" | "pending" | "skipped" | "failed";
export type ProcessingStage = {
  id: string;
  label: string;
  status: ProcessingStageStatus;
  /** Short factual explanation for skipped/failed stages (never invented). */
  note?: string;
};
export type ProcessingState = "idle" | "running" | "completed" | "failed" | "cancelled";

export type WebsiteJobView = {
  jobId: string;
  url: string;
  /** Raw automation-job status: pending | running | completed | failed | cancelled | dead_letter. */
  status: string;
  scores?: { performance: number | null; accessibility: number | null; seo: number | null } | null;
  preliminaryScore?: number | null;
  finalScore?: number | null;
  error?: string | null;
};

export type ProcessingCounters = {
  recordsRetrieved: number;
  recordsProcessed: number;
  websitesQueued: number;
  websitesAnalyzed: number;
  aiCalls: number;
  rejected: number;
  qualified: number;
  costINR: number;
};

function formatElapsed(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${seconds % 60}s`;
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

const WEBSITE_STATUS_LABEL: Record<string, string> = {
  pending: "Queued",
  running: "Analyzing",
  completed: "Completed",
  failed: "Failed",
  cancelled: "Cancelled",
  dead_letter: "Failed (retries exhausted)",
  skipped: "Skipped",
  timed_out: "Timed out",
};

const websiteStatusTone = (status: string) =>
  status === "completed"
    ? "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-900/40 dark:bg-emerald-900/10 dark:text-emerald-200"
    : status === "running"
      ? "border-primary/40 bg-primary/10 text-primary"
      : status === "failed" || status === "dead_letter" || status === "timed_out"
        ? "border-destructive/40 bg-destructive/10 text-destructive"
        : status === "cancelled" || status === "skipped"
          ? "border-border bg-muted text-muted-foreground"
          : "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-900/40 dark:bg-amber-900/10 dark:text-amber-200";

function StageIcon({ status }: { status: ProcessingStageStatus }) {
  if (status === "done") return <Check className="h-3.5 w-3.5" aria-hidden />;
  if (status === "active") return <Loader2 className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" aria-hidden />;
  if (status === "skipped") return <MinusCircle className="h-3.5 w-3.5" aria-hidden />;
  if (status === "failed") return <AlertTriangle className="h-3.5 w-3.5" aria-hidden />;
  return <CircleDashed className="h-3.5 w-3.5" aria-hidden />;
}

/**
 * Live AI processing panel for Smart Discovery. Purely presentational: every
 * value comes from real state (stages are derived from actual execution,
 * counters from real runs/jobs). It never invents progress, counts or AI
 * activity. Animations are CSS-only and disabled under prefers-reduced-motion.
 */
export function SmartProcessingPanel({
  state,
  stages,
  counters,
  websiteJobs,
  workerOnline,
  elapsedMs,
  marketScope,
  cancel,
}: {
  state: ProcessingState;
  stages: ProcessingStage[];
  counters: ProcessingCounters;
  websiteJobs: WebsiteJobView[];
  workerOnline: boolean | null;
  elapsedMs: number;
  marketScope: string;
  cancel?: () => void;
}) {
  const applicable = stages.filter((stage) => stage.status !== "skipped");
  const done = applicable.filter((stage) => stage.status === "done").length;
  const active = stages.find((stage) => stage.status === "active");
  const running = state === "running";
  const terminalLabel =
    state === "completed"
      ? "Analysis complete"
      : state === "failed"
        ? "Analysis stopped with an error"
        : state === "cancelled"
          ? "Analysis cancelled"
          : "Live AI processing";
  const announced = active?.label ?? terminalLabel;

  return (
    <section
      aria-busy={running}
      aria-label="AI processing activity"
      data-testid="smart-processing"
      data-processing-state={state}
      className="space-y-3 rounded-md border border-primary/30 bg-primary/[0.03] p-3"
    >
      <p className="sr-only" role="status" aria-live="polite">
        {announced}
      </p>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="smart-ai-glow rounded-full border border-primary/30 bg-background p-1.5">
            <BrainCircuit
              className={`h-4 w-4 text-primary ${running ? "animate-pulse motion-reduce:animate-none" : ""}`}
              aria-hidden
            />
          </span>
          <div>
            <p className="text-sm font-medium" data-testid="smart-processing-title">
              {terminalLabel}
            </p>
            <p className="text-[11px] text-muted-foreground" data-testid="smart-processing-stage">
              {active ? active.label : running ? "Starting…" : "No stage running"}
              {elapsedMs > 0 ? ` · ${formatElapsed(elapsedMs)} elapsed` : ""}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <span
            className="inline-flex items-center gap-1 rounded-full border border-border px-2 py-0.5 text-muted-foreground"
            data-testid="smart-processing-worker"
            data-worker-online={workerOnline === null ? "unknown" : workerOnline ? "true" : "false"}
          >
            {workerOnline === false ? (
              <WifiOff className="h-3 w-3 text-amber-600" aria-hidden />
            ) : (
              <Globe2 className="h-3 w-3" aria-hidden />
            )}
            Local worker: {workerOnline === null ? "checking" : workerOnline ? "online" : "offline"}
          </span>
          <span className="rounded-full border border-border px-2 py-0.5 text-muted-foreground">
            {marketScope === "domestic" ? "Domestic" : marketScope === "international" ? "International" : "Domestic + international"}
          </span>
          {running && cancel && (
            <button type="button" onClick={cancel} className="rounded-full border border-border px-2 py-0.5 hover:bg-muted">
              Cancel
            </button>
          )}
        </div>
      </div>

      {applicable.length > 0 && (
        <div>
          <div
            className="h-1.5 w-full overflow-hidden rounded-full bg-muted"
            role="progressbar"
            aria-label="Completed processing stages"
            aria-valuemin={0}
            aria-valuemax={applicable.length}
            aria-valuenow={done}
            data-testid="smart-processing-progress"
            data-stages-done={done}
            data-stages-total={applicable.length}
          >
            <div
              className={`h-full rounded-full bg-primary transition-all duration-500 ${running ? "animate-pulse motion-reduce:animate-none" : ""}`}
              style={{ width: `${Math.round((done / applicable.length) * 100)}%` }}
            />
          </div>
          <p className="mt-1 text-[10px] text-muted-foreground">
            {done} of {applicable.length} applicable stages complete
          </p>
        </div>
      )}

      <ol className="space-y-1.5 border-l border-border/70 pl-3" data-testid="smart-processing-stages">
        {stages.map((stage) => (
          <li
            key={stage.id}
            data-stage-id={stage.id}
            data-stage-status={stage.status}
            className={`flex items-start gap-2 text-xs ${
              stage.status === "active"
                ? "font-medium text-foreground"
                : stage.status === "failed"
                  ? "text-destructive"
                  : stage.status === "done"
                    ? "text-muted-foreground"
                    : stage.status === "skipped"
                      ? "text-muted-foreground/60"
                      : "text-muted-foreground/80"
            }`}
          >
            <span
              className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${
                stage.status === "done"
                  ? "border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-900/40 dark:bg-emerald-900/10 dark:text-emerald-300"
                  : stage.status === "active"
                    ? "border-primary/40 bg-primary/10 text-primary animate-pulse motion-reduce:animate-none"
                    : stage.status === "failed"
                      ? "border-destructive/40 bg-destructive/10 text-destructive"
                      : "border-border text-muted-foreground"
              }`}
            >
              <StageIcon status={stage.status} />
            </span>
            <span className="pt-0.5">
              {stage.label}
              {stage.status === "skipped" && <span className="ml-1 text-[10px]">(not applicable)</span>}
              {stage.status === "active" && <span className="ml-1 text-[10px] text-primary">in progress</span>}
              {stage.status === "failed" && <span className="ml-1 text-[10px]">(did not complete)</span>}
              {stage.note && <span className="ml-1 text-[10px] text-muted-foreground">· {stage.note}</span>}
            </span>
          </li>
        ))}
      </ol>

      <dl className="grid grid-cols-2 gap-1.5 text-[11px] sm:grid-cols-4" data-testid="smart-processing-counters">
        {(
          [
            ["Records retrieved", counters.recordsRetrieved],
            ["Records processed", counters.recordsProcessed],
            ["Websites queued", counters.websitesQueued],
            ["Websites analyzed", counters.websitesAnalyzed],
            ["AI calls", counters.aiCalls],
            ["Rejected", counters.rejected],
            ["Qualified prospects", counters.qualified],
            ["API spend", `INR ${counters.costINR}`],
          ] as Array<[string, number | string]>
        ).map(([label, value]) => (
          <div key={label} className="rounded border border-border/70 bg-background/60 px-2 py-1">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="font-medium">{value}</dd>
          </div>
        ))}
      </dl>

      {websiteJobs.length > 0 ? (
        <div className="space-y-1.5" data-testid="smart-website-jobs">
          <p className="text-[11px] font-medium">Website analysis (Lighthouse)</p>
          <div className="grid gap-1.5 sm:grid-cols-2">
            {websiteJobs.map((job) => (
              <div
                key={job.jobId}
                className="smart-result-enter space-y-1 rounded border border-border/70 bg-background/60 p-2 text-[11px]"
                data-testid="website-job-card"
                data-website-job-status={job.status}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate" title={job.url}>
                    {job.url.replace(/^https:\/\//, "").slice(0, 42)}
                  </span>
                  <span className={`shrink-0 rounded-full border px-1.5 py-0.5 text-[10px] ${websiteStatusTone(job.status)}`}>
                    {WEBSITE_STATUS_LABEL[job.status] ?? job.status}
                  </span>
                </div>
                {job.scores && (
                  <p className="text-muted-foreground">
                    Performance {job.scores.performance ?? "n/a"} · Accessibility {job.scores.accessibility ?? "n/a"} · SEO{" "}
                    {job.scores.seo ?? "n/a"}
                  </p>
                )}
                {typeof job.preliminaryScore === "number" || typeof job.finalScore === "number" ? (
                  <p className="text-muted-foreground">
                    Preliminary {job.preliminaryScore ?? "n/a"}/100 → final {job.finalScore ?? "n/a"}/100
                  </p>
                ) : null}
                {job.error && <p className="text-destructive">{job.error}</p>}
              </div>
            ))}
          </div>
        </div>
      ) : running ? (
        <div className="grid gap-1.5 sm:grid-cols-2" aria-hidden data-testid="smart-processing-skeleton">
          {[0, 1].map((index) => (
            <div key={index} className="animate-pulse motion-reduce:animate-none space-y-1.5 rounded border border-border/60 p-2">
              <div className="h-2 w-2/3 rounded bg-muted" />
              <div className="h-2 w-1/2 rounded bg-muted" />
            </div>
          ))}
        </div>
      ) : null}
    </section>
  );
}
