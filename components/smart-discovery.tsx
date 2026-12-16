"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { BrainCircuit } from "lucide-react";
import { appConfirm } from "@/components/app-dialogs";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  SmartProcessingPanel,
  type ProcessingCounters,
  type ProcessingStage,
  type ProcessingStageStatus,
  type ProcessingState,
  type WebsiteJobView,
} from "@/components/smart-processing-panel";
import { formatIndustry } from "@/lib/industry";
import { evidenceKinds } from "@/lib/ai/discovery-strategy";
import { tedNoticesToEntries } from "@/lib/ted";
import { contractsFinderNoticesToEntries } from "@/lib/contracts-finder";
import { findTenderNoticesToEntries } from "@/lib/find-tender";
import { canadaBuysNoticesToEntries } from "@/lib/canadabuys";
import { orchestrateSources } from "@/lib/ai/source-orchestration";
import { countryCodeFromName, planOvertureJobs } from "@/lib/ai/overture-planning";
import { BUSINESS_OPPORTUNITY_LABELS, opportunityMode } from "@/lib/ai/opportunity-mode";
import type {
  OpportunityType,
  SmartCandidate,
  SmartDraft,
  SmartRejected,
  SmartStats,
} from "@/lib/ai/smart-discovery";
import {
  excludesGovernmentSources,
  opportunitySources,
  tenderFeedKind,
} from "@/lib/ai/smart-discovery";

const endpoint = "/api/v1/research/discovery";

const MARKET_OPTIONS: Array<[string, string]> = [
  ["domestic", "Domestic"],
  ["international", "International (remote delivery)"],
  ["both", "Both"],
];
const OPPORTUNITY_OPTIONS: Array<[string, string]> = [
  ["all", "All permitted"],
  ["direct", "Direct customers"],
  ["freelance", "Freelance projects"],
  ["government", "Government tenders"],
  ["contract", "Contract projects"],
  ["website", "Website prospects"],
  ["international", "International"],
];

type IcpRow = {
  id: string;
  name: string;
  version: number;
  status: string;
  targetIndustries?: string[];
  locations?: Array<{ locality?: string; city?: string; state?: string; country?: string }>;
  positiveKeywords?: string[];
  negativeKeywords?: string[];
  products?: string[];
  scoreThreshold?: number;
};

type FeedRow = {
  id: string;
  name: string;
  url: string;
  authorizedBy?: string | null;
  authorizedAt?: string | null;
};

type SmartRunRow = {
  id: string;
  status: string;
  error: string | null;
  createdAt: string;
  foundCount: number;
  createdCount: number;
  results: SmartCandidate[] | null;
  criteria: {
    version?: string;
    search?: { mode?: string; location?: string };
    diagnostics?: {
      duplicates?: Array<{ company: string; reason: string }>;
      rejected?: Record<string, number>;
      checkedAt?: string;
      queries?: string[];
    };
    smart?: {
      stats?: SmartStats;
      rejected?: SmartRejected[];
      duplicates?: Array<{ company: string; reason: string }>;
      warnings?: string[];
      usage?: Record<string, number>;
      icpIds?: string[];
      icpVersions?: Array<{ id: string; version: number; name?: string }>;
      feeds?: Array<{ id: string; name: string; url: string }>;
      sources?: string[];
      overture?: {
        jobId?: string;
        researchRunId?: string;
        mergedAt?: string;
        records?: number;
        candidates?: number;
        rejected?: number;
        duplicates?: number;
        datasetRelease?: string | null;
        attribution?: string | null;
        websiteStage?: "pending" | "done";
        websiteStartedAt?: string;
        websiteJobs?: Array<{ recordId?: string; jobId?: string; url?: string }>;
      };
      overtureJobs?: Array<{
        jobId?: string;
        researchRunId?: string;
        mergedAt?: string;
        records?: number;
        candidates?: number;
        rejected?: number;
        duplicates?: number;
        datasetRelease?: string | null;
        attribution?: string | null;
        websiteStage?: "pending" | "done";
        websiteStartedAt?: string;
        websiteJobs?: Array<{ recordId?: string; jobId?: string; url?: string }>;
      }>;
    };
  };
};

type DiscoveryData = {
  owner: boolean;
  scope: string;
  industry: string;
  offers: string[];
  profile?: {
    version: string;
    products: string[];
    minimum?: number;
    sources?: string[];
    template?: { name?: string; sources?: string[] };
    locations?: string[];
  };
  feeds: FeedRow[];
  runs: SmartRunRow[];
};

type FeedEntry = {
  id?: string;
  title: string;
  url: string;
  summary: string;
  published?: string;
  organization?: string;
  feedUrl: string;
};

type ReviewForm = {
  company: string;
  title: string;
  industry: string;
  location: string;
  url: string;
  evidence: string;
  kind: string;
  published: string;
  deadline: string;
  budget: string;
  eligibility: string;
  quantity: string;
  contactChannel: string;
  explicit: boolean;
  withdrawn: boolean;
  authorized: boolean;
};

type OvertureJobState = {
  status: string;
  workerOnline: boolean | null;
  resultCount: number;
  error: string | null;
  createdAt: string | null;
  datasetRelease: string | null;
};

function formatElapsed(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${seconds % 60}s`;
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

const locationLabel = (location: { locality?: string; city?: string; state?: string; country?: string }) =>
  [location.locality, location.city, location.state, location.country].filter(Boolean).join(", ");

const classificationLabel = (value: string) =>
  value.startsWith("explicit")
    ? "Verified requirement"
    : value === "inferred"
      ? "Inferred potential customer"
      : value === "insufficient_evidence"
        ? "Insufficient evidence"
        : value === "withdrawn"
          ? "Withdrawn"
          : value === "expired"
            ? "Expired"
            : value;

const reviewStatusLabel = (value: string) =>
  value === "pending"
    ? "Pending human review"
    : value === "approved"
      ? "Evidence approved"
      : value === "rejected"
        ? "Rejected"
        : value === "in_crm"
          ? "Already in CRM"
          : value;

function Stat({ label, value, hint }: { label: string; value: number | string; hint?: string }) {
  return (
    <div className="rounded-md border border-border px-3 py-2" data-stat={label.toLowerCase().replace(/\s+/g, "-")}>
      <p className="text-lg font-semibold">{value}</p>
      <p className="text-[11px] text-muted-foreground">{label}</p>
      {hint && <p className="text-[10px] text-muted-foreground">{hint}</p>}
    </div>
  );
}

/**
 * Smart Discovery: the default Research experience.
 *
 * Select an approved ICP -> Find Customers -> review relevant opportunities ->
 * approve. It orchestrates the existing profile, ICP merge, evidence engine,
 * feed reader and approval workflow; it never approves evidence or certifies a
 * source on its own.
 */
export function SmartDiscovery() {
  const [data, setData] = useState<DiscoveryData | null>(null);
  const [icps, setIcps] = useState<IcpRow[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [location, setLocation] = useState("");
  const [locationTouched, setLocationTouched] = useState(false);
  const [limit, setLimit] = useState(5);
  const [marketScope, setMarketScope] = useState("domestic");
  const [opportunityTypes, setOpportunityTypes] = useState<string[]>(["all"]);
  const [feedIds, setFeedIds] = useState<string[]>([]);
  const [feedsTouched, setFeedsTouched] = useState(false);
  const [running, setRunning] = useState(false);
  const [stage, setStage] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [runId, setRunId] = useState<string | null>(null);
  const [attempted, setAttempted] = useState(false);
  const [notices, setNotices] = useState<string[]>([]);
  const [review, setReview] = useState<SmartCandidate | null>(null);
  const [proposal, setProposal] = useState<Record<string, any> | null>(null);
  const [proposalText, setProposalText] = useState("");
  const [proposalBusy, setProposalBusy] = useState(false);
  const [proposalError, setProposalError] = useState<string | null>(null);
  const [reviewForm, setReviewForm] = useState<ReviewForm | null>(null);
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiNotice, setAiNotice] = useState<string | null>(null);
  const [checked, setChecked] = useState<string[]>([]);
  const [busyAction, setBusyAction] = useState(false);
  const [newFeed, setNewFeed] = useState({ url: "", authorized: false });
  const [feedBusy, setFeedBusy] = useState(false);
  const [tedBusy, setTedBusy] = useState(false);
  const [cfBusy, setCfBusy] = useState(false);
  const [cfError, setCfError] = useState<string | null>(null);
  const [cf, setCf] = useState<{
    total: number;
    scanned: number;
    notices: Array<{
      id: string;
      title: string;
      buyer: string | null;
      deadline: string | null;
      value: number | null;
      currency: string | null;
      category: string;
      url: string;
    }>;
  } | null>(null);
  const [overtureIds, setOvertureIds] = useState<string[]>([]);
  const [overtureById, setOvertureById] = useState<Record<string, OvertureJobState>>({});
  const [sourceStatus, setSourceStatus] = useState<{
    overtureStatus: string | null;
    workerOnline: boolean | null;
  } | null>(null);
  const [overtureNotice, setOvertureNotice] = useState<string | null>(null);
  const [nowTick, setNowTick] = useState(() => Date.now());
  const mergeAttemptRef = useRef("");
  const retryRef = useRef(false);
  // Live processing tracker (UI only - never affects qualification).
  const [searchStartedAt, setSearchStartedAt] = useState<number | null>(null);
  const [liveEntries, setLiveEntries] = useState(0);
  const [websiteJobsById, setWebsiteJobsById] = useState<
    Record<string, { status: string; error: string | null; scores: WebsiteJobView["scores"] }>
  >({});
  const [tedError, setTedError] = useState<string | null>(null);
  const [ted, setTed] = useState<{
    total: number;
    query: string;
    notices: Array<{
      id: string;
      title: string;
      buyer: string | null;
      buyerCountry: string | null;
      deadline: string | null;
      category: string;
      url: string;
    }>;
  } | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const prefsLoadedRef = useRef(false);
  const prefsLocationRef = useRef(false);

  // Persist Smart Discovery selections (market, opportunity types, location,
  // limit, ICPs) per workspace so a page refresh does not silently roll them
  // back to defaults. Values stay client-side only; every search still sends
  // them explicitly and the server re-validates authorization.
  useEffect(() => {
    if (!data?.scope || prefsLoadedRef.current) return;
    prefsLoadedRef.current = true;
    try {
      const raw = localStorage.getItem(`smart-discovery-prefs:${data.scope}`);
      if (!raw) return;
      const prefs = JSON.parse(raw) as Record<string, unknown>;
      if (Array.isArray(prefs.selected)) {
        const ids = prefs.selected.filter((id): id is string => typeof id === "string");
        if (ids.length) setSelected(ids.slice(0, 5));
      }
      if (typeof prefs.location === "string" && prefs.location.trim()) {
        setLocation(prefs.location.slice(0, 120));
        setLocationTouched(true);
        prefsLocationRef.current = true;
      }
      if (typeof prefs.limit === "number" && [1, 3, 5, 10, 20].includes(prefs.limit)) {
        setLimit(prefs.limit);
      }
      if (typeof prefs.marketScope === "string" && ["domestic", "international", "both"].includes(prefs.marketScope)) {
        setMarketScope(prefs.marketScope);
      }
      if (Array.isArray(prefs.opportunityTypes)) {
        const allowed = ["all", "direct", "freelance", "government", "contract", "website", "international"];
        const types = prefs.opportunityTypes.filter(
          (t): t is string => typeof t === "string" && allowed.includes(t)
        );
        if (types.length) setOpportunityTypes(types.slice(0, 7));
      }
    } catch {
      /* corrupted prefs are ignored; defaults apply */
    }
  }, [data?.scope]);

  useEffect(() => {
    if (!data?.scope || !prefsLoadedRef.current) return;
    try {
      localStorage.setItem(
        `smart-discovery-prefs:${data.scope}`,
        JSON.stringify({ selected, location, limit, marketScope, opportunityTypes })
      );
    } catch {
      /* storage full/blocked: persistence is best-effort */
    }
  }, [data?.scope, selected, location, limit, marketScope, opportunityTypes]);

  const load = useCallback(async () => {
    const [discovery, profiles, registry] = await Promise.all([
      fetch(endpoint, { cache: "no-store" }).then((res) => (res.ok ? res.json() : null)),
      fetch("/api/v1/icps", { cache: "no-store" }).then((res) => (res.ok ? res.json() : null)),
      fetch("/api/v1/research/source-registry", { cache: "no-store" })
        .then((res) => (res.ok ? res.json() : null))
        .catch(() => null),
    ]);
    if (registry) {
      const overtureSource = (registry.sources ?? []).find((s: any) => s.id === "overture_places");
      setSourceStatus({
        overtureStatus: overtureSource?.status ?? null,
        workerOnline:
          typeof registry.runtime?.overture_places?.workerOnline === "boolean"
            ? registry.runtime.overture_places.workerOnline
            : null,
      });
    }
    if (discovery) setData(discovery);
    const rows: IcpRow[] = Array.isArray(profiles?.data) ? profiles.data : [];
    setIcps(rows);
    const approved = rows.filter((row) => row.status === "approved");
    setSelected((current) => {
      const valid = current.filter((id) => approved.some((row) => row.id === id));
      return valid.length ? valid : approved.slice(0, 1).map((row) => row.id);
    });
    setFeedIds((current) => {
      const feeds: FeedRow[] = discovery?.feeds ?? [];
      const valid = current.filter((id) => feeds.some((feed) => feed.id === id));
      return valid.length || feedsTouched ? valid : feeds.map((feed) => feed.id);
    });
  }, [feedsTouched]);

  useEffect(() => {
    load().catch(() => setError("Smart Discovery could not load. Check your workspace and permissions."));
  }, [load]);

  useEffect(() => {
    const refresh = () => load().catch(() => undefined);
    window.addEventListener("discovery-profile-updated", refresh);
    return () => window.removeEventListener("discovery-profile-updated", refresh);
  }, [load]);

  // Keep Overture/worker availability visible before any search is run.
  useEffect(() => {
    const timer = setInterval(async () => {
      try {
        const res = await fetch("/api/v1/research/source-registry", { cache: "no-store" });
        if (!res.ok) return;
        const registry = await res.json();
        const overtureSource = (registry.sources ?? []).find((s: any) => s.id === "overture_places");
        setSourceStatus({
          overtureStatus: overtureSource?.status ?? null,
          workerOnline:
            typeof registry.runtime?.overture_places?.workerOnline === "boolean"
              ? registry.runtime.overture_places.workerOnline
              : null,
        });
      } catch {
        /* transient: next refresh retries */
      }
    }, 30000);
    return () => clearInterval(timer);
  }, []);

  const approvedIcps = useMemo(() => icps.filter((icp) => icp.status === "approved"), [icps]);
  const drafts = useMemo(() => icps.filter((icp) => icp.status !== "approved"), [icps]);
  const feeds = data?.feeds ?? [];
  const selectedIcps = approvedIcps.filter((icp) => selected.includes(icp.id));

  useEffect(() => {
    if (locationTouched || prefsLocationRef.current || !selectedIcps.length) return;
    setLocation(
      selectedIcps
        .flatMap((icp) => (icp.locations ?? []).map(locationLabel))
        .find(Boolean) ?? ""
    );
  }, [selectedIcps, locationTouched]);

  const smartRuns = useMemo(
    () => (data?.runs ?? []).filter((run) => !!run.criteria?.smart),
    [data]
  );
  const activeRun = useMemo(
    () => smartRuns.find((run) => run.id === runId) ?? smartRuns[0],
    [smartRuns, runId]
  );
  const stats = useMemo(() => {
    const stored = activeRun?.criteria.smart?.stats;
    if (!stored) return undefined;
    const results = activeRun?.results ?? [];
    return {
      ...stored,
      pendingReview: results.filter((item) => item.reviewStatus === "pending").length,
      approvedQualified: results.filter(
        (item) => item.reviewStatus === "approved" || item.reviewStatus === "in_crm"
      ).length,
    };
  }, [activeRun]);
  const candidates = useMemo(
    () => (activeRun?.results ?? []).filter((item) => item.reviewStatus !== "rejected"),
    [activeRun]
  );
  const rejectedCandidates = useMemo(
    () => (activeRun?.results ?? []).filter((item) => item.reviewStatus === "rejected"),
    [activeRun]
  );
  const verified = candidates.filter((item) => item.classification.startsWith("explicit"));
  const inferred = candidates.filter((item) => !item.classification.startsWith("explicit"));
  const rejected = activeRun?.criteria.smart?.rejected ?? [];
  const duplicates = activeRun?.criteria.smart?.duplicates ?? [];
  const icpName = (id?: string) =>
    activeRun?.criteria.smart?.icpVersions?.find((icp) => icp.id === id)?.name ??
    approvedIcps.find((icp) => icp.id === id)?.name ??
    "Approved ICP";

  // Overture (Task 3 + M02 multi-location): job ids are persisted on the
  // Smart run, so reopening a run resumes polling/merging without creating
  // duplicate jobs. Bounded to at most 3 locations per search.
  const smartOvertureList = activeRun?.criteria.smart?.overtureJobs?.length
    ? activeRun.criteria.smart.overtureJobs
    : activeRun?.criteria.smart?.overture?.jobId
      ? [activeRun.criteria.smart.overture]
      : [];
  const effectiveOvertureIds = overtureIds.length
    ? overtureIds
    : smartOvertureList.map((entry) => entry.jobId).filter((id): id is string => !!id);
  const storedEntryFor = (id: string) => smartOvertureList.find((entry) => entry.jobId === id);
  const overtureMergedSignature = smartOvertureList.map((entry) => entry.mergedAt ?? "").join("|");
  const overtureAnyActive = Object.values(overtureById).some(
    (state) => state.status === "pending" || state.status === "running"
  );
  // Website intelligence stage (Lighthouse before final qualification): while
  // any Overture entry is still "pending", the merge is not final yet.
  const websiteAnyPending = smartOvertureList.some((entry) => entry.websiteStage === "pending");
  const processingActive = running || overtureAnyActive || websiteAnyPending;

  useEffect(() => {
    if (!processingActive) return;
    const timer = setInterval(() => setNowTick(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [processingActive]);

  useEffect(() => {
    if (!effectiveOvertureIds.length) return;
    let stopped = false;
    const poll = async () => {
      for (const jobId of effectiveOvertureIds) {
        if (stopped) return;
        try {
          const res = await fetch(`/api/v1/research/overture-jobs/${jobId}`, { cache: "no-store" });
          if (stopped) return;
          if (!res.ok) {
            if (res.status === 404) {
              setOvertureNotice("An Overture job for this search is no longer available.");
            }
            continue;
          }
          const job = await res.json();
          if (stopped) return;
          setOvertureById((prev) => ({
            ...prev,
            [jobId]: {
              status: job.status,
              workerOnline: typeof job.worker?.online === "boolean" ? job.worker.online : null,
              resultCount: typeof job.resultCount === "number" ? job.resultCount : 0,
              error: job.error ?? null,
              createdAt: job.createdAt ?? null,
              datasetRelease: job.connector?.datasetRelease ?? null,
            },
          }));
          if (job.status !== "completed" || !activeRun || storedEntryFor(jobId)?.mergedAt) continue;
          const mergeKey = `${activeRun.id}:${jobId}`;
          if (mergeAttemptRef.current.includes(mergeKey) || !data?.scope || !data?.profile?.version) continue;
          mergeAttemptRef.current = `${mergeAttemptRef.current}|${mergeKey}`;
          const mergeRes = await fetch(endpoint, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: "smart-overture-merge",
              runId: activeRun.id,
              overtureJobId: jobId,
              confirm: true,
              scope: data.scope,
              version: data.profile.version,
            }),
          });
          const mergeJson = await mergeRes.json().catch(() => null);
          if (stopped) return;
          if (!mergeRes.ok) {
            mergeAttemptRef.current = mergeAttemptRef.current.replace(mergeKey, "");
            setOvertureNotice(mergeJson?.error?.message || "Overture results could not be added to this run yet.");
            continue;
          }
          if (mergeJson?.stage === "website_pending") {
            mergeAttemptRef.current = mergeAttemptRef.current.replace(mergeKey, "");
            setOvertureNotice(
              mergeJson.warnings?.[0] ?? "Website analysis running on the local worker…"
            );
            continue;
          }
          if (mergeJson.added > 0) {
            toast.success(`${mergeJson.added} potential business(es) from Overture added for human review`);
          } else {
            toast.info("Overture completed; no new businesses passed qualification for this run.");
          }
          await load().catch(() => undefined);
        } catch {
          /* transient network failure: the next poll retries */
        }
      }
    };
    void poll();
    const timer = setInterval(() => void poll(), 5000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
    // smartOvertureList is derived from activeRun; resubscribe on its identity inputs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [effectiveOvertureIds.join(","), activeRun?.id, overtureMergedSignature, data?.scope, data?.profile?.version]);

  // Website analysis jobs for this run. The job ids are persisted on the
  // Overture entries, so a page refresh resumes tracking. Status comes from
  // the existing generic job API and scores from its linked ResearchRun -
  // nothing is inferred.
  const websiteJobList = useMemo(() => {
    const seen = new Set<string>();
    const list: Array<{ jobId: string; url: string }> = [];
    for (const entry of smartOvertureList) {
      for (const job of entry.websiteJobs ?? []) {
        if (!job?.jobId || seen.has(job.jobId)) continue;
        seen.add(job.jobId);
        list.push({ jobId: String(job.jobId), url: String(job.url ?? "") });
      }
    }
    return list;
  }, [smartOvertureList]);
  const websiteJobSignature = websiteJobList.map((job) => job.jobId).join(",");

  useEffect(() => {
    if (!websiteJobSignature) return;
    let stopped = false;
    const poll = async () => {
      for (const jobId of websiteJobSignature.split(",")) {
        if (stopped) return;
        try {
          const res = await fetch(`/api/v1/jobs/${jobId}`, { cache: "no-store" });
          if (!res.ok) continue;
          const json = await res.json();
          if (stopped) return;
          const status = String(json?.job?.status ?? "unknown");
          const observation = Array.isArray(json?.researchRun?.results)
            ? json.researchRun.results[0]
            : null;
          const rawScores = observation?.scores ?? null;
          setWebsiteJobsById((prev) => ({
            ...prev,
            [jobId]: {
              status,
              error: json?.job?.error ?? null,
              scores: rawScores
                ? {
                    performance: typeof rawScores.performance === "number" ? rawScores.performance : null,
                    accessibility: typeof rawScores.accessibility === "number" ? rawScores.accessibility : null,
                    seo: typeof rawScores.seo === "number" ? rawScores.seo : null,
                  }
                : null,
            },
          }));
        } catch {
          /* transient network failure: the next poll retries */
        }
      }
    };
    void poll();
    if (!websiteAnyPending) return () => { stopped = true; };
    const timer = setInterval(() => void poll(), 5000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [websiteJobSignature, websiteAnyPending]);

  const cancelOverture = async (jobId: string) => {
    try {
      const res = await fetch(`/api/v1/research/overture-jobs/${jobId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "cancel" }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.error?.message || "Could not cancel the Overture job");
      setOvertureById((prev) =>
        prev[jobId] ? { ...prev, [jobId]: { ...prev[jobId], status: json.status ?? "cancelled" } } : prev
      );
      toast.success("Overture job cancelled");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not cancel the Overture job");
    }
  };

  const findCustomers = async () => {
    // Prevent accidental duplicate submissions (the button is disabled while
    // running, this guards programmatic re-entry too).
    if (running) return;
    // Consume the Retry intent exactly once: an early return must not leak it
    // into the next ordinary search (which would needlessly skip dedup).
    const shouldRetry = retryRef.current;
    retryRef.current = false;
    if (!selected.length) return toast.error("Select an approved ICP first.");
    if (!data?.profile) return toast.error("Approve the free-only discovery profile in Advanced settings first.");
    const controller = new AbortController();
    abortRef.current = controller;
    setRunning(true);
    setSearchStartedAt(Date.now());
    setLiveEntries(0);
    setAttempted(true);
    setRunId(null);
    setError(null);
    setNotices([]);
    setReview(null);
    setOvertureIds([]);
    setOvertureById({});
    setOvertureNotice(null);
    mergeAttemptRef.current = "";
    try {
      const feedWarnings: string[] = [];
      const overtureWarnings: string[] = [];
      // Overture (Task 3): plan from approved ICP + location, enqueue through
      // the existing job API, and let cloud sources continue independently.
      // The DuckDB query never blocks this request; polling + merge below
      // add the directory prospects once the local worker completes.
      let overtureJobIdForRun: string | undefined;
      let overtureJobIdsForRun: string[] = [];
      const planResult = planOvertureJobs({
        locationText: location,
        icpLocations: selectedIcps.flatMap((icp) => icp.locations ?? []),
        icpIds: selected,
        targetIndustries: selectedIcps.flatMap((icp) => icp.targetIndustries ?? []),
        products: selectedIcps.flatMap((icp) => icp.products ?? []),
        keywords: selectedIcps.flatMap((icp) => icp.positiveKeywords ?? []),
        marketScope,
        opportunityTypes,
        limit,
        homeCountry:
          countryCodeFromName(
            selectedIcps.flatMap((icp) => (icp.locations ?? []).map((loc) => loc.country)).find(Boolean)
          ) ?? undefined,
      });
      if (planResult.ok) {
        const collected: Record<string, OvertureJobState> = {};
        for (const plan of planResult.plans) {
          try {
            const res = await fetch("/api/v1/research/overture-jobs", {
              method: "POST",
              headers: { "Content-Type": "application/json", "Idempotency-Key": plan.planKey },
              body: JSON.stringify({
                bbox: plan.bbox,
                country: plan.country,
                locality: plan.locality,
                categories: plan.categories,
                maxResults: plan.maxResults,
                timeoutMs: plan.timeoutMs,
                icpIds: selected,
                authorized: true,
              }),
              signal: controller.signal,
            });
            const json = await res.json().catch(() => null);
            if (!res.ok) throw new Error(json?.error?.message || "could not be queued");
            overtureJobIdsForRun.push(json.jobId);
            collected[json.jobId] = {
              status: json.status,
              workerOnline: typeof json.worker?.online === "boolean" ? json.worker.online : null,
              resultCount: 0,
              error: null,
              createdAt: json.createdAt ?? null,
              datasetRelease: json.connector?.datasetRelease ?? null,
            };
            if (json.duplicate) {
              overtureWarnings.push(`Reused the already-queued Overture job for ${plan.matchedLocation}.`);
            }
          } catch (err) {
            if (err instanceof Error && err.name === "AbortError") throw err;
            overtureWarnings.push(
              `Overture directory search for ${plan.matchedLocation} could not be queued: ${err instanceof Error ? err.message : "failed"}. Other sources continue.`
            );
          }
        }
        if (overtureJobIdsForRun.length) {
          overtureJobIdForRun = overtureJobIdsForRun[0];
          setOvertureIds(overtureJobIdsForRun);
          setOvertureById(collected);
        }
      } else {
        overtureWarnings.push(planResult.message);
      }
      const chosenFeeds = feeds.filter((feed) => feedIds.includes(feed.id));
      // Opportunity-type source filtering: government tender feeds are not
      // even retrieved when the selected opportunity types exclude
      // government sources (e.g. Direct customers + Website prospects).
      // The server applies the same rule as defense in depth.
      const permittedKinds = opportunitySources(opportunityTypes as OpportunityType[]);
      const govExcluded = excludesGovernmentSources(permittedKinds);
      const skippedFeeds = govExcluded
        ? chosenFeeds.filter((feed) => !!tenderFeedKind(feed.url))
        : [];
      for (const feed of skippedFeeds) {
        feedWarnings.push(
          `Skipped ${feed.name}: government tender feed — not part of the selected opportunity types.`
        );
      }
      const retrievedFeeds = chosenFeeds.filter((feed) => !skippedFeeds.includes(feed));
      const tedKeywords = Array.from(
        new Set(
          selectedIcps.flatMap((icp) => [...(icp.positiveKeywords ?? []), ...(icp.products ?? [])])
        )
      ).slice(0, 10);
      const requests = [
        ...retrievedFeeds.map((feed) => ({
          key: `feed:${feed.id}`,
          name: feed.name,
          run: async (signal: AbortSignal): Promise<FeedEntry[]> => {
            const res = await fetch("/api/v1/research/evidence/feed", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ url: feed.url, authorized: true }),
              signal,
            });
            const json = await res.json().catch(() => null);
            if (!res.ok) throw new Error(json?.error?.message || "could not be retrieved");
            return ((json.entries ?? []) as FeedEntry[]).map((entry) => ({
              ...entry,
              feedUrl: feed.url,
            }));
          },
        })),
        ...(marketScope !== "domestic" && tedKeywords.length && !govExcluded
          ? [
              {
                key: "ted",
                name: "TED (EU)",
                run: async (signal: AbortSignal): Promise<FeedEntry[]> => {
                  const res = await fetch("/api/v1/research/ted", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ keywords: tedKeywords, limit: 20 }),
                    signal,
                  });
                  const json = await res.json().catch(() => null);
                  if (!res.ok) throw new Error(json?.error?.message || "could not be retrieved");
                  return tedNoticesToEntries(json.notices ?? []) as FeedEntry[];
                },
              },
            ]
          : []),
        ...(marketScope !== "domestic" && tedKeywords.length && !govExcluded
          ? [
              {
                key: "contracts-finder",
                name: "Contracts Finder (UK)",
                run: async (signal: AbortSignal): Promise<FeedEntry[]> => {
                  const res = await fetch("/api/v1/research/contracts-finder", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ keywords: tedKeywords, limit: 20 }),
                    signal,
                  });
                  const json = await res.json().catch(() => null);
                  if (!res.ok) throw new Error(json?.error?.message || "could not be retrieved");
                  return contractsFinderNoticesToEntries(json.notices ?? []) as FeedEntry[];
                },
              },
            ]
          : []),
        ...(marketScope !== "domestic" && tedKeywords.length && !govExcluded
          ? [
              {
                key: "find-tender",
                name: "Find a Tender (UK)",
                run: async (signal: AbortSignal): Promise<FeedEntry[]> => {
                  const res = await fetch("/api/v1/research/find-tender", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ keywords: tedKeywords, limit: 20 }),
                    signal,
                  });
                  const json = await res.json().catch(() => null);
                  if (!res.ok) throw new Error(json?.error?.message || "could not be retrieved");
                  return findTenderNoticesToEntries(json.notices ?? []) as FeedEntry[];
                },
              },
            ]
          : []),
        ...(marketScope !== "domestic" && tedKeywords.length && !govExcluded
          ? [
              {
                key: "canadabuys",
                name: "CanadaBuys (CA)",
                run: async (signal: AbortSignal): Promise<FeedEntry[]> => {
                  const res = await fetch("/api/v1/research/canadabuys", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ keywords: tedKeywords, limit: 20 }),
                    signal,
                  });
                  const json = await res.json().catch(() => null);
                  if (!res.ok) throw new Error(json?.error?.message || "could not be retrieved");
                  return canadaBuysNoticesToEntries(json.notices ?? []) as FeedEntry[];
                },
              },
            ]
          : []),
      ];
      setStage(requests.length ? "Retrieving authorized sources…" : "Evaluating reviewed evidence…");
      const batch = await orchestrateSources(requests, {
        concurrency: 3,
        timeoutMs: 30_000,
        signal: controller.signal,
      });
      if (batch.cancelled) throw new DOMException("Aborted", "AbortError");
      feedWarnings.push(...batch.errors);
      // Contracts Finder and Find a Tender can surface the same opportunity;
      // dedupe identical buyer+title entries before qualification.
      const seenEntries = new Set<string>();
      const entries = batch.items.filter((entry) => {
        const key = `${(entry.organization ?? "").toLowerCase()}|${entry.title.toLowerCase()}`;
        if (seenEntries.has(key)) return false;
        seenEntries.add(key);
        return true;
      });
      setStage("Filtering, extracting and ranking against your approved ICP…");
      setLiveEntries(entries.length);
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "smart",
          icpIds: selected,
          location: location.trim() || undefined,
          limit,
          marketScope,
          opportunityTypes,
          overtureJobId: overtureJobIdForRun,
          overtureJobIds: overtureJobIdsForRun,
          entries,
          scope: data.scope,
          version: data.profile.version,
          retry: shouldRetry,
        }),
        signal: controller.signal,
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.error?.message || "Smart Discovery failed");
      setRunId(json.runId);
      setNotices([...feedWarnings, ...overtureWarnings, ...(json.warnings ?? [])]);
      setStage("Completed");
      await load();
      if (json.duplicateRequest) toast.info("An identical search just ran - its saved results were reused.");
      else
        toast.success(
          `${json.stats.relevant} relevant requirement(s) · ${json.stats.pendingReview} pending review`
        );
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        setStage("");
        setError("Search cancelled. Any completed stage remains in Research history.");
        await load().catch(() => undefined);
      } else {
        setStage("");
        setError(err instanceof Error ? err.message : "Smart Discovery failed");
      }
    } finally {
      setRunning(false);
      abortRef.current = null;
    }
  };

  const openReview = (candidate: SmartCandidate) => {
    setReview(candidate);
    setProposal(null);
    setProposalText("");
    setProposalError(null);
    setReviewError(null);
    setAiNotice(null);
    const draft: Partial<SmartDraft> = candidate.draft ?? {};
    setReviewForm({
      company: candidate.company ?? draft.company ?? "",
      title: candidate.title ?? draft.title ?? "",
      industry: candidate.industry ?? draft.industry ?? "",
      location: candidate.location ?? draft.location ?? "",
      url: candidate.url ?? draft.url ?? "",
      evidence: candidate.evidence ?? draft.evidence ?? "",
      kind: candidate.kind ?? draft.kind ?? "request",
      published: candidate.published ?? draft.published ?? "",
      deadline: candidate.deadline ?? draft.deadline ?? "",
      budget: candidate.budget ?? draft.budget ?? "",
      eligibility: candidate.eligibility ?? draft.eligibility ?? "",
      quantity: candidate.quantity ?? draft.quantity ?? "",
      contactChannel: candidate.contactChannel ?? draft.contactChannel ?? "",
      explicit: !!candidate.explicit,
      withdrawn: !!candidate.withdrawn,
      authorized: false,
    });
  };

  const action = async (payload: Record<string, unknown>, success: string) => {
    if (busyAction) return;
    setBusyAction(true);
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...payload, scope: data?.scope, version: data?.profile?.version }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.error?.message || "Request failed");
      toast.success(success);
      await load();
      return json;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Request failed");
      return null;
    } finally {
      setBusyAction(false);
    }
  };

  const approve = async () => {
    if (!activeRun || !review || !reviewForm) return;
    if (!reviewForm.authorized) {
      setReviewError("Confirm you verified the source and have permission to store these facts.");
      return;
    }
    setReviewError(null);
    const json = await action(
      {
        action: "approve-evidence",
        runId: activeRun.id,
        draftId: review.id,
        confirm: true,
        values: {
          company: reviewForm.company,
          title: reviewForm.title,
          industry: reviewForm.industry,
          location: reviewForm.location,
          url: reviewForm.url,
          evidence: reviewForm.evidence,
          kind: reviewForm.kind,
          published: reviewForm.published || undefined,
          deadline: reviewForm.deadline || undefined,
          budget: reviewForm.budget || undefined,
          eligibility: reviewForm.eligibility || undefined,
          quantity: reviewForm.quantity || undefined,
          contactChannel: reviewForm.contactChannel || undefined,
          explicit: reviewForm.explicit,
          withdrawn: reviewForm.withdrawn,
        },
      },
      "Evidence approved"
    );
    if (json) {
      setReview(null);
      setReviewForm(null);
    }
  };

  const reject = async (candidate: SmartCandidate) => {
    if (!activeRun) return;
    if (!(await appConfirm("Reject this requirement? The decision is kept for audit."))) return;
    const json = await action(
      { action: "reject-evidence", runId: activeRun.id, draftId: candidate.id, confirm: true },
      "Requirement rejected"
    );
    if (json && review?.id === candidate.id) {
      setReview(null);
      setReviewForm(null);
    }
  };

  const accept = async (candidate: SmartCandidate) => {
    if (!activeRun) return;
    if (!(await appConfirm("Add this organization to CRM for manual review without sending a message?")))
      return;
    await action(
      { action: "accept", runId: activeRun.id, evidenceId: candidate.id, confirm: true },
      "Lead added for manual review"
    );
  };

  const batchReject = async () => {
    if (!activeRun || !checked.length) return;
    if (!(await appConfirm(`Reject ${checked.length} selected requirement(s)?`))) return;
    for (const id of checked) {
      await action(
        { action: "reject-evidence", runId: activeRun.id, draftId: id, confirm: true },
        "Requirement rejected"
      );
    }
    setChecked([]);
  };

  const localAi = async () => {
    if (!reviewForm) return;
    setAiBusy(true);
    setAiNotice(null);
    try {
      const res = await fetch("/api/v1/research/evidence/extract", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: `${reviewForm.title}\n\n${reviewForm.evidence}`,
          ...(reviewForm.url ? { sourceUrl: reviewForm.url } : {}),
          useLocalAi: true,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.error?.message || "Extraction failed");
      const fields = json.data ?? {};
      const next = { ...reviewForm };
      const map: Array<[keyof ReviewForm, string]> = [
        ["company", "organization"],
        ["industry", "buyerIndustry"],
        ["location", "location"],
        ["published", "published"],
        ["deadline", "deadline"],
        ["budget", "budget"],
        ["eligibility", "eligibility"],
        ["quantity", "quantity"],
        ["contactChannel", "channel"],
      ];
      let filled = 0;
      for (const [key, field] of map) {
        const value = fields[field]?.value;
        if (value && !String(next[key] ?? "")) {
          (next as Record<string, unknown>)[key] = value;
          filled++;
        }
      }
      if (fields.explicitDemand?.value === "true") next.explicit = true;
      if (fields.withdrawn?.value === "true") next.withdrawn = true;
      setReviewForm(next);
      setAiNotice(
        `${json.aiNotice ?? json.note ?? "Local AI extraction completed."} ${filled} empty field(s) filled; existing values were kept.`
      );
    } catch (err) {
      setAiNotice(err instanceof Error ? err.message : "Local AI extraction failed.");
    } finally {
      setAiBusy(false);
    }
  };

  const prepareProposalDraft = async () => {
    if (!activeRun || !review) return;
    setProposalBusy(true);
    setProposalError(null);
    try {
      const res = await fetch("/api/v1/research/proposals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ runId: activeRun.id, candidateId: review.id }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.error?.message || "Proposal draft could not be prepared");
      const draft = json.proposal;
      setProposal(draft);
      const list = (label: string, items: string[]) =>
        items?.length ? `${label}:\n${items.map((i) => `- ${i}`).join("\n")}` : "";
      setProposalText(
        [
          draft.requirementSummary,
          draft.solution ? `Suggested solution: ${draft.solution}` : "",
          list("Scope", draft.scope),
          list("Deliverables", draft.deliverables),
          list("Timeline (to confirm)", draft.timeline),
          list("Budget assumptions", draft.budgetAssumptions),
          list("Eligibility from source", draft.eligibility?.fromSource),
          list("Eligibility declared by company (unverified)", draft.eligibility?.declared),
          list("Not established", draft.eligibility?.notEstablished),
          list("Questions for the buyer", draft.questions),
          list("Risks and dependencies", draft.risks),
          draft.nextAction ? `Next action: ${draft.nextAction}` : "",
          draft.disclaimer ?? "",
        ]
          .filter(Boolean)
          .join("\n\n")
      );
      toast.success("Proposal draft prepared - nothing was sent");
    } catch (err) {
      setProposalError(err instanceof Error ? err.message : "Proposal draft could not be prepared");
    } finally {
      setProposalBusy(false);
    }
  };

  const saveFeed = async () => {
    if (!newFeed.url.trim() || !newFeed.authorized) return;
    setFeedBusy(true);
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "feed-save",
          url: newFeed.url.trim(),
          authorized: true,
          scope: data?.scope,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.error?.message || "Could not save the feed");
      setNewFeed({ url: "", authorized: false });
      setFeedsTouched(false);
      toast.success("Authorized feed saved");
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save the feed");
    } finally {
      setFeedBusy(false);
    }
  };

  const revokeFeed = async (feed: FeedRow) => {    if (!(await appConfirm(`Revoke authorization for ${feed.name}? Smart Discovery will stop retrieving it.`)))
      return;
    setFeedBusy(true);
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "feed-revoke", feedId: feed.id, confirm: true, scope: data?.scope }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.error?.message || "Could not revoke the feed");
      toast.success("Feed authorization revoked");
      setFeedsTouched(false);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not revoke the feed");
    } finally {
      setFeedBusy(false);
    }
  };

  const searchTed = async () => {
    if (!selectedIcps.length) {
      setTedError("Select an approved ICP first.");
      return;
    }
    const keywords = Array.from(
      new Set(
        selectedIcps.flatMap((icp) => [...(icp.positiveKeywords ?? []), ...(icp.products ?? [])])
      )
    ).slice(0, 10);
    if (!keywords.length) {
      setTedError("The selected ICP has no keywords or products.");
      return;
    }
    setTedBusy(true);
    setTedError(null);
    try {
      const res = await fetch("/api/v1/research/ted", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ keywords, limit: 10 }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.error?.message || "TED search failed");
      setTed(json);
    } catch (err) {
      setTedError(err instanceof Error ? err.message : "TED search failed");
    } finally {
      setTedBusy(false);
    }
  };

  const searchContractsFinder = async () => {
    if (!selectedIcps.length) {
      setCfError("Select an approved ICP first.");
      return;
    }
    const keywords = Array.from(
      new Set(
        selectedIcps.flatMap((icp) => [...(icp.positiveKeywords ?? []), ...(icp.products ?? [])])
      )
    ).slice(0, 10);
    if (!keywords.length) {
      setCfError("The selected ICP has no keywords or products.");
      return;
    }
    setCfBusy(true);
    setCfError(null);
    try {
      const res = await fetch("/api/v1/research/contracts-finder", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ keywords, limit: 10 }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.error?.message || "Contracts Finder search failed");
      setCf(json);
    } catch (err) {
      setCfError(err instanceof Error ? err.message : "Contracts Finder search failed");
    } finally {
      setCfBusy(false);
    }
  };

  const usage = activeRun?.criteria.smart?.usage;
  // Effective qualification threshold = strictest of profile minimum and the
  // selected approved ICPs' thresholds (the profile field alone understates it).
  const effectiveMinimum = Math.max(
    data?.profile?.minimum ?? 0,
    ...selectedIcps.map((icp) => icp.scoreThreshold ?? 0)
  );
  // Overture readiness guidance (confirmed prod defect 2026-12-16): directory
  // records merge only when the approved discovery profile includes the
  // "business" source kind and at least one product linked to a selected ICP.
  // Surface the exact remediation instead of silently rejecting every record.
  const profileProductOverlap = selectedIcps
    .flatMap((icp) => icp.products ?? [])
    .some((product) => (data?.profile?.products ?? []).includes(product));
  const profileSources = data?.profile?.sources ?? data?.profile?.template?.sources;
  const missingBusinessSource = Array.isArray(profileSources) && !profileSources.includes("business");
  const overtureConfigIssues: string[] = [
    ...(data?.profile && selectedIcps.length && !profileProductOverlap
      ? [
          "No product linked to the selected ICP is in your approved discovery profile. Add the ICP products in Advanced settings → Profile and re-approve the profile.",
        ]
      : []),
    ...(data?.profile && missingBusinessSource
      ? [
          "Your approved discovery profile does not include the Direct business source, so Overture directory records would be rejected during qualification. Enable it in Advanced settings → Profile and re-approve.",
        ]
      : []),
  ];
  const nextPending = candidates.find(
    (candidate) => candidate.reviewStatus === "pending" && candidate.id !== review?.id
  );

  // ---- Live processing tracker (presentation only) ----
  // Derived strictly from real state: nothing here changes the search or its
  // qualification outcome.
  const governmentOnly =
    opportunityTypes.length > 0 && opportunityTypes.every((type) => type === "government");
  const overtureApplicable = effectiveOvertureIds.length > 0 || (running && !governmentOnly);
  const mergeEntryComplete = (id: string) => {
    const entry = storedEntryFor(id);
    return !!entry?.mergedAt && entry?.websiteStage === "done";
  };
  const allMerged = effectiveOvertureIds.length > 0 && effectiveOvertureIds.every(mergeEntryComplete);
  const websiteEntriesDone =
    effectiveOvertureIds.length > 0 &&
    effectiveOvertureIds.every((id) => storedEntryFor(id)?.websiteStage === "done");
  const overtureCompleted =
    Object.values(overtureById).some((state) => state.status === "completed") ||
    smartOvertureList.some((entry) => !!entry.mergedAt);
  const processingState: ProcessingState = running
    ? "running"
    : websiteAnyPending || overtureAnyActive
      ? "running"
      : error
        ? error.startsWith("Search cancelled")
          ? "cancelled"
          : "failed"
        : attempted || activeRun
          ? "completed"
          : "idle";

  // Real run data for the tracker (null only while a brand-new search has not
  // been saved yet - never mix in a previous run's counters).
  const progressRun = running && !runId ? null : activeRun;
  const progressStats = progressRun?.criteria.smart?.stats;
  const progressUsage = progressRun?.criteria.smart?.usage;
  const progressResults = progressRun?.results ?? [];
  const websiteJobCount = smartOvertureList.reduce(
    (total, entry) => total + (entry.websiteJobs ?? []).length,
    0
  );
  const websiteJobStatuses = websiteJobList
    .map((job) => websiteJobsById[job.jobId]?.status)
    .filter((status): status is string => !!status);
  const websiteJobsCompleted = websiteJobStatuses.filter((status) => status === "completed").length;
  const websiteJobsFailed = websiteJobStatuses.filter((status) =>
    ["failed", "dead_letter", "cancelled"].includes(status)
  ).length;
  const aiCallsUsed = Number(progressUsage?.aiCalls ?? 0);
  const aiAttempts = Number(progressUsage?.enrichmentAttempts ?? 0);
  const aiOutcome: ProcessingStageStatus = aiCallsUsed > 0 ? "done" : aiAttempts > 0 ? "failed" : "skipped";
  const aiNote =
    aiCallsUsed > 0
      ? `${aiCallsUsed} local AI call(s) recorded`
      : aiAttempts > 0
        ? "AI attempt returned no usable result - deterministic fallback used"
        : "no record required AI extraction";

  const processingStages: ProcessingStage[] = (() => {
    const finished = processingState === "completed";
    const stopped = processingState === "failed" || processingState === "cancelled";
    const retrieving = running && stage.startsWith("Retrieving");
    const evaluating = running && stage.startsWith("Filtering");
    const started = running || attempted || !!activeRun;
    // A stage is only "done" when its work actually executed: zero queued
    // Lighthouse jobs is "not applicable", never a completed analysis.
    const lighthouseStatus: ProcessingStageStatus = !overtureApplicable
      ? "skipped"
      : websiteEntriesDone || allMerged
        ? websiteJobCount === 0
          ? "skipped"
          : websiteJobsCompleted > 0
            ? "done"
            : websiteJobsFailed > 0
              ? "failed"
              : "done"
        : websiteAnyPending || (overtureCompleted && !allMerged)
          ? "active"
          : "pending";
    const aiStatus: ProcessingStageStatus = !overtureApplicable
      ? finished
        ? aiOutcome
        : evaluating
          ? "active"
          : "pending"
      : websiteEntriesDone
        ? allMerged
          ? aiOutcome
          : "active"
        : "pending";
    const stages: ProcessingStage[] = [
      { id: "profile", label: "Understanding Company Profile", status: data?.profile ? "done" : "active" },
      { id: "strategy", label: "Preparing ICP Search Strategy", status: selected.length ? "done" : "active" },
      { id: "sources", label: "Selecting Authorized Sources", status: started ? "done" : "pending" },
      {
        id: "discovery",
        label: "Discovering Businesses and Opportunities",
        status: !overtureApplicable
          ? "skipped"
          : allMerged
            ? "done"
            : overtureAnyActive
              ? "active"
              : overtureCompleted
                ? "done"
                : started
                  ? "active"
                  : "pending",
        note: !overtureApplicable ? "not part of the selected opportunity types" : undefined,
      },
      {
        id: "retrieve",
        label: "Retrieving Source Records",
        status: retrieving ? "active" : evaluating || (!running && started) ? "done" : "pending",
      },
      {
        id: "lighthouse",
        label: "Analyzing Websites with Lighthouse",
        status: lighthouseStatus,
        note:
          lighthouseStatus === "skipped" && overtureApplicable && started
            ? "no Lighthouse job was queued for these records"
            : lighthouseStatus === "failed"
              ? "website analysis did not complete"
              : undefined,
      },
      {
        id: "ai-relevance",
        label: "Analyzing Business Relevance with AI",
        status: aiStatus,
        note: aiStatus === "failed" || aiStatus === "skipped" ? aiNote : undefined,
      },
      {
        id: "qualification",
        label: "Applying Qualification Rules",
        status: finished || allMerged ? "done" : evaluating || (websiteEntriesDone && !allMerged) ? "active" : "pending",
      },
      {
        id: "ranking",
        label: "Ranking and Deduplicating Results",
        status: finished ? "done" : evaluating || (allMerged && !finished) ? "active" : "pending",
      },
      {
        id: "review",
        label: "Preparing Results for Human Review",
        status: finished ? "done" : "pending",
      },
    ];
    return stopped
      ? stages.map((item) => (item.status === "active" ? { ...item, status: "pending" as const } : item))
      : stages;
  })();

  const liveCounters: ProcessingCounters = {
    recordsRetrieved:
      liveEntries +
      (Object.values(overtureById).length
        ? Object.values(overtureById).reduce((total, state) => total + (state.resultCount || 0), 0)
        : smartOvertureList.reduce((total, entry) => total + Number(entry.records ?? 0), 0)),
    recordsProcessed: progressStats?.scanned ?? 0,
    websitesQueued: websiteJobList.length,
    websitesAnalyzed: websiteJobList.filter(
      (job) => websiteJobsById[job.jobId]?.status === "completed"
    ).length,
    aiCalls: progressUsage?.aiCalls ?? 0,
    rejected: progressStats?.rejected ?? 0,
    qualified: progressResults.filter((item) => item.reviewStatus !== "rejected").length,
    costINR: progressUsage?.costINR ?? 0,
  };
  const websiteJobViews: WebsiteJobView[] = websiteJobList.map((job) => {
    const live = websiteJobsById[job.jobId];
    const candidate = (activeRun?.results ?? []).find(
      (item) => item.url && job.url && item.url.replace(/\/$/, "").startsWith(job.url.replace(/\/$/, ""))
    );
    const rawStatus = live?.status ?? (websiteAnyPending ? "pending" : "unknown");
    const status =
      !job.url
        ? "skipped"
        : rawStatus === "failed" && live?.error && /timeout|timed out/i.test(live.error)
          ? "timed_out"
          : rawStatus;
    return {
      jobId: job.jobId,
      url: job.url,
      status,
      scores: live?.scores ?? null,
      preliminaryScore:
        typeof candidate?.draft?.preliminaryScore === "number" ? candidate.draft.preliminaryScore : null,
      finalScore: typeof candidate?.score === "number" ? candidate.score : null,
      error: live?.error ?? null,
    };
  });
  const processingStartedAtMs = searchStartedAt ?? (activeRun ? Date.parse(activeRun.createdAt) : null);
  const processingElapsedMs =
    processingActive && processingStartedAtMs ? Math.max(0, nowTick - processingStartedAtMs) : 0;
  const panelWorkerOnline =
    sourceStatus?.workerOnline ??
    (Object.values(overtureById).find((state) => typeof state.workerOnline === "boolean")?.workerOnline ??
      null);

  return (
    <Card id="smart-discovery" className="border-primary/40">
      <CardHeader className="space-y-2">
        <CardTitle>Smart Discovery</CardTitle>
        <p className="text-sm text-muted-foreground">
          Select an approved ICP, click once, and review only the requirements that fit your business.
          Sources stay authorized and every opportunity needs your approval before it reaches CRM.
        </p>
        {data?.profile && (
          <p className="text-xs text-muted-foreground" data-testid="smart-context">
            {formatIndustry(data.industry)} · approved products: {data.profile.products.join(", ") || "none"} ·
            approved ICPs: {approvedIcps.length} · effective qualification threshold {effectiveMinimum}/100
          </p>
        )}
        <p className="text-xs text-muted-foreground" data-testid="overture-source-status" role="status">
          {sourceStatus === null
            ? "Checking Overture and local worker status…"
            : sourceStatus.overtureStatus === "verified"
              ? `Overture Places: ready (free, local worker) · Local worker: ${
                  sourceStatus.workerOnline === true
                    ? "online"
                    : sourceStatus.workerOnline === false
                      ? "offline — start `node scripts/worker-local.js` on your machine; queued jobs run automatically when it connects"
                      : "status unknown"
                }`
              : "Overture Places: not available for this workspace"}
        </p>
        {!!overtureConfigIssues.length && (
          <div
            className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900/40 dark:bg-amber-900/10 dark:text-amber-200"
            data-testid="overture-config-warning"
            role="alert"
          >
            <p className="font-medium">Overture directory records need one profile fix:</p>
            <ul className="list-disc pl-5">
              {overtureConfigIssues.map((issue) => (
                <li key={issue}>{issue}</li>
              ))}
            </ul>
          </div>
        )}
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        <div className="grid gap-3 md:grid-cols-3">
          <div className="space-y-1.5 md:col-span-1">
            <p className="text-sm font-medium">Approved ICP or product</p>
            {approvedIcps.length === 0 && drafts.length === 0 && (
              <p className="text-xs text-muted-foreground">No ICP profiles yet. Create one on the ICP Profiles page.</p>
            )}
            <div className="max-h-44 space-y-1 overflow-y-auto rounded-md border border-border p-2">
              {approvedIcps.map((icp) => (
                <label key={icp.id} className="flex cursor-pointer items-start gap-2 text-xs">
                  <input
                    type="checkbox"
                    checked={selected.includes(icp.id)}
                    onChange={(event) =>
                      setSelected((current) =>
                        event.target.checked
                          ? [...current, icp.id].slice(0, 5)
                          : current.filter((id) => id !== icp.id)
                      )
                    }
                  />
                  <span>
                    {icp.name} <span className="text-muted-foreground">v{icp.version}</span>
                  </span>
                </label>
              ))}
              {drafts.map((icp) => (
                <label key={icp.id} className="flex items-start gap-2 text-xs text-muted-foreground" title="Approve this ICP before it can run">
                  <input type="checkbox" disabled />
                  <span>
                    {icp.name} <span>({icp.status} - not available)</span>
                  </span>
                </label>
              ))}
            </div>
          </div>
          <label className="space-y-1">
            Target location
            <Input
              id="smart-location"
              value={location}
              placeholder="Defaults from the selected ICP"
              onChange={(event) => {
                setLocation(event.target.value);
                setLocationTouched(true);
              }}
            />
            <span className="text-[11px] text-muted-foreground">Used for geographic relevance; clear it to use the approved profile locations.</span>
          </label>
          <label className="space-y-1">
            Maximum number of results
            <select
              id="smart-limit"
              className="block h-10 w-full rounded-md border bg-background px-3"
              value={limit}
              onChange={(event) => setLimit(Number(event.target.value))}
            >
              {[1, 3, 5, 10, 20].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
            <span className="text-[11px] text-muted-foreground">At most five can be accepted into CRM per search.</span>
          </label>
          <label className="space-y-1">
            Market
            <select
              id="smart-market"
              className="block h-10 w-full rounded-md border bg-background px-3"
              value={marketScope}
              onChange={(event) => setMarketScope(event.target.value)}
            >
              {MARKET_OPTIONS.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
            <span className="text-[11px] text-muted-foreground">
              International allows remote delivery, so a foreign buyer is not rejected only for location.
            </span>
          </label>
          <div className="space-y-1 md:col-span-2" data-testid="opportunity-types">
            <p className="text-sm font-medium">Opportunity types</p>
            <div className="flex flex-wrap gap-1.5 text-xs">
              {OPPORTUNITY_OPTIONS.map(([value, label]) => (
                <label key={value} className="flex items-center gap-1 rounded border border-border px-2 py-1">
                  <input
                    type="checkbox"
                    checked={opportunityTypes.includes("all") || opportunityTypes.includes(value)}
                    onChange={(event) =>
                      setOpportunityTypes((current) => {
                        if (value === "all") return event.target.checked ? ["all"] : [];
                        const next = current.filter((item) => item !== "all");
                        return event.target.checked
                          ? [...next, value]
                          : next.filter((item) => item !== value);
                      })
                    }
                  />
                  {label}
                </label>
              ))}
            </div>
            <span className="text-[11px] text-muted-foreground">
              Narrows which permitted evidence kinds are searched. Freelance and government sources still
              require an authorized source.
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button id="smart-find" type="button" onClick={findCustomers} disabled={running || !selected.length} aria-busy={running}>
            {running ? (
              <>
                <BrainCircuit className="animate-pulse motion-reduce:animate-none" aria-hidden />
                AI is discovering customers...
              </>
            ) : (
              "Find Customers with AI"
            )}
          </Button>
          {running && (
            <>
              <span id="smart-stage" className="text-xs text-muted-foreground" role="status">
                {stage}
              </span>
              <div className="h-1.5 w-40 overflow-hidden rounded-full bg-muted">
                <div className="h-full w-1/2 animate-pulse rounded-full bg-primary" />
              </div>
              <Button type="button" size="sm" variant="outline" onClick={() => abortRef.current?.abort()}>
                Cancel
              </Button>
            </>
          )}
          {activeRun && !running && (
            <Button type="button" size="sm" variant="outline" onClick={() => { retryRef.current = true; void findCustomers(); }}>
              Retry
            </Button>
          )}
        </div>
        {error && (
          <p role="alert" className="text-xs text-destructive">
            {error}
          </p>
        )}
        {!!notices.length && (
          <ul className="list-disc space-y-0.5 pl-5 text-xs text-amber-700">
            {notices.map((notice) => (
              <li key={notice}>{notice}</li>
            ))}
          </ul>
        )}

        {(running || attempted || activeRun) && (
          <SmartProcessingPanel
            state={processingState}
            stages={processingStages}
            counters={liveCounters}
            websiteJobs={websiteJobViews}
            workerOnline={panelWorkerOnline}
            elapsedMs={processingElapsedMs}
            marketScope={marketScope}
            cancel={running ? () => abortRef.current?.abort() : undefined}
          />
        )}

        {effectiveOvertureIds.map((jobId) => {
          const jobState = overtureById[jobId] ?? null;
          const entry = storedEntryFor(jobId);
          const displayStatus =
            jobState?.status ?? (entry ? (entry.mergedAt ? "completed" : "pending") : null);
          if (!displayStatus) return null;
          const merged = !!entry?.mergedAt;
          const waitingForWorker = displayStatus === "pending" && jobState?.workerOnline === false;
          return (
            <div
              key={jobId}
              className="space-y-1 rounded-md border border-border p-3"
              data-testid="overture-status"
              data-overture-status={displayStatus}
              data-job-id={jobId}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-medium">
                  Overture Places — potential businesses{" "}
                  <span className="text-muted-foreground">(local worker · directory prospects, not buyer requirements)</span>
                </p>
                {(displayStatus === "pending" || displayStatus === "running") && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    data-testid="overture-cancel"
                    onClick={() => cancelOverture(jobId)}
                  >
                    Cancel Overture job
                  </Button>
                )}
              </div>
              <p role="status" className="text-xs">
                {displayStatus === "expired"
                  ? "Expired before execution (30-minute limit)"
                  : waitingForWorker
                    ? "Waiting for local worker (queued)"
                    : displayStatus === "pending"
                      ? "Queued"
                      : displayStatus === "running"
                        ? "Running on the local worker"
                        : displayStatus === "completed"
                          ? "Completed"
                          : displayStatus === "failed"
                            ? "Failed"
                            : displayStatus === "cancelled"
                              ? "Cancelled"
                              : displayStatus}
                {jobState?.createdAt && (displayStatus === "pending" || displayStatus === "running")
                  ? ` · elapsed ${formatElapsed(nowTick - Date.parse(jobState.createdAt))}`
                  : ""}
                {displayStatus === "completed" && jobState ? ` · ${jobState.resultCount} record(s) retrieved` : ""}
                {merged ? ` · ${entry?.candidates ?? 0} added for human review (${entry?.records ?? 0} record(s) scanned)` : ""}
              </p>
              {waitingForWorker && (
                <p className="text-xs text-amber-700">
                  No local worker is online. On the owner&apos;s machine, install Python + DuckDB once
                  (`pip install duckdb`), then start the worker with `node scripts/worker-local.js` (or the
                  worker supervisor). This queued job runs automatically when it connects and expires 30
                  minutes after enqueue.
                </p>
              )}
              {displayStatus === "failed" && jobState?.error && (
                <p role="alert" className="text-xs text-destructive">
                  {jobState.error}
                </p>
              )}
              {(merged || displayStatus === "completed") && (
                <p className="text-xs text-muted-foreground">
                  Dataset release {jobState?.datasetRelease ?? entry?.datasetRelease ?? "unknown"} ·
                  attribution: {entry?.attribution ?? "Overture Maps Foundation - Places"} · additional cost INR 0
                </p>
              )}
              {overtureNotice && <p className="text-xs text-amber-700">{overtureNotice}</p>}
            </div>
          );
        })}

        <details className="rounded-md border border-border p-3" data-testid="smart-sources">
          <summary className="cursor-pointer text-xs font-medium">
            Sources used automatically · reviewed evidence · first-party enquiries · {feeds.length} authorized
            feed(s)
          </summary>
          <div className="mt-3 space-y-2 text-xs">
            <p className="text-muted-foreground">
              Approved evidence and permitted first-party enquiries are always reviewed. Feeds are retrieved only
              after an owner saves and authorizes them; nothing is scraped and entry links are not followed.
            </p>
            {feeds.length === 0 && (
              <p className="text-muted-foreground">
                No authorized requirement feed saved. Add one below to discover new requirements automatically.
              </p>
            )}
            {feeds.map((feed) => (
              <div key={feed.id} className="flex flex-wrap items-center justify-between gap-2 rounded border border-border/70 p-2">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={feedIds.includes(feed.id)}
                    onChange={(event) => {
                      setFeedsTouched(true);
                      setFeedIds((current) =>
                        event.target.checked ? [...current, feed.id] : current.filter((id) => id !== feed.id)
                      );
                    }}
                  />
                  <span>
                    {feed.name} · <span className="text-muted-foreground">{feed.url}</span>
                  </span>
                </label>
                {data?.owner && (
                  <Button type="button" size="sm" variant="outline" disabled={feedBusy} onClick={() => revokeFeed(feed)}>
                    Revoke
                  </Button>
                )}
              </div>
            ))}
            {data?.owner && (
              <div className="space-y-2 rounded border border-dashed border-border p-2">
                <Input
                  id="smart-feed-url"
                  placeholder="https://buyer.example/requirements.xml (RSS, Atom or JSON)"
                  value={newFeed.url}
                  onChange={(event) => setNewFeed({ ...newFeed, url: event.target.value })}
                />
                <label className="flex items-start gap-2">
                  <input
                    type="checkbox"
                    checked={newFeed.authorized}
                    onChange={(event) => setNewFeed({ ...newFeed, authorized: event.target.checked })}
                  />{" "}
                  I am authorized to retrieve this feed and its entries for evidence review, with permission to
                  store and use the facts. No login, CAPTCHA or paywall is bypassed.
                </label>
                <Button
                  id="smart-feed-save"
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={feedBusy || !newFeed.url.trim() || !newFeed.authorized}
                  onClick={saveFeed}
                >
                  Save authorized feed
                </Button>
              </div>
            )}
            <div className="space-y-2 rounded border border-dashed border-border p-2" data-testid="official-sources">
              <p className="font-medium">Official open sources</p>
              <p className="text-muted-foreground">
                TED (EU procurement) · official Search API, no key, free · attribution: Publications
                Office of the European Union.
              </p>
              <Button
                id="smart-ted-search"
                type="button"
                size="sm"
                variant="outline"
                disabled={tedBusy}
                onClick={searchTed}
              >
                {tedBusy ? "Searching TED…" : "Search TED notices"}
              </Button>
              {tedError && (
                <p role="alert" className="text-destructive">
                  {tedError}
                </p>
              )}
              {ted && (
                <div className="space-y-2" data-testid="ted-results">
                  <p>
                    {ted.total} matching TED notice(s) · query: <span className="text-muted-foreground">{ted.query}</span>
                  </p>
                  <ul className="max-h-60 space-y-1 overflow-y-auto pr-1">
                    {ted.notices.map((notice) => (
                      <li key={notice.id} className="rounded border border-border/70 p-2">
                        <p className="font-medium">{notice.title}</p>
                        <p className="text-muted-foreground">
                          {notice.buyer ?? "Buyer unknown"} · {notice.buyerCountry ?? "country unknown"} ·{" "}
                          {notice.category.replace(/_/g, " ")} · closes {notice.deadline ?? "unknown"}
                        </p>
                        <a
                          className="underline"
                          href={notice.url}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          Open official notice
                        </a>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <p className="text-muted-foreground">
                Contracts Finder (UK) · official OCDS open data (OGL), no key, free · recent active
                notices filtered client-side by your ICP keywords · attribution: Cabinet Office / Crown
                Commercial Service.
              </p>
              <Button
                id="smart-cf-search"
                type="button"
                size="sm"
                variant="outline"
                disabled={cfBusy}
                onClick={searchContractsFinder}
              >
                {cfBusy ? "Searching Contracts Finder…" : "Search Contracts Finder notices"}
              </Button>
              {cfError && (
                <p role="alert" className="text-destructive">
                  {cfError}
                </p>
              )}
              {cf && (
                <div className="space-y-2" data-testid="cf-results">
                  <p>
                    {cf.total} matching active notice(s) from {cf.scanned} recent release(s) scanned
                  </p>
                  <ul className="max-h-60 space-y-1 overflow-y-auto pr-1">
                    {cf.notices.map((notice) => (
                      <li key={notice.id} className="rounded border border-border/70 p-2">
                        <p className="font-medium">{notice.title}</p>
                        <p className="text-muted-foreground">
                          {notice.buyer ?? "Buyer unknown"} ·{" "}
                          {notice.value !== null
                            ? `${notice.currency ?? ""} ${notice.value.toLocaleString("en-GB")}`
                            : "value unknown"}{" "}
                          · closes {notice.deadline ?? "unknown"}
                        </p>
                        <a className="underline" href={notice.url} target="_blank" rel="noopener noreferrer">
                          Open official notice
                        </a>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>
        </details>

        {activeRun && stats && (
          <div className="space-y-3" data-testid="smart-dashboard" data-processing-active={processingActive}>
            {attempted && !runId && !processingActive && (
              <p
                role="status"
                className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900/40 dark:bg-amber-900/10 dark:text-amber-200"
              >
                Your latest search did not complete, so no new run was saved. The results below are from
                the previous run on {new Date(activeRun.createdAt).toLocaleString()}.
              </p>
            )}
            {processingActive && (
              <p
                role="status"
                className="rounded-md border border-primary/30 bg-primary/5 px-3 py-2 text-xs"
                data-testid="smart-provisional"
              >
                Analysis in progress - the counters below are provisional and may still change. Records
                already retrieved are preserved.
                {[...notices, ...(activeRun.criteria.smart?.warnings ?? [])].some((notice) =>
                  /reused/i.test(notice)
                )
                  ? " Reused records are being reprocessed through the current qualification pipeline."
                  : ""}
              </p>
            )}
            <div className="grid grid-cols-2 gap-2 md:grid-cols-3 lg:grid-cols-6">
              <Stat label="Total scanned" value={stats.scanned} />
              <Stat label="Relevant" value={stats.relevant} hint={`${stats.verified} verified · ${stats.inferred} inferred`} />
              <Stat label="Rejected" value={stats.rejected} />
              <Stat label="Duplicates" value={stats.duplicates} />
              <Stat label="Pending review" value={stats.pendingReview} />
              <Stat label="Approved qualified" value={stats.approvedQualified} />
            </div>
            <p className="text-xs text-muted-foreground">
              {processingActive ? "Analysis in progress" : `Run ${activeRun.status.replace(/_/g, " ")}`} ·{" "}
              {new Date(activeRun.createdAt).toLocaleString()} ·{" "}
              {usage
                ? ` ${usage.feedRequests ?? 0} feed request(s), ${usage.aiCalls ?? 0} AI call(s), INR ${usage.costINR ?? 0} cost`
                : " no external cost"}{" "}
              · Scores measure fit, not purchase probability.
            </p>
            {!!activeRun.criteria.smart?.warnings?.length && (
              <ul className="list-disc space-y-0.5 pl-5 text-xs text-amber-700">
                {activeRun.criteria.smart.warnings.map((warning) => (
                  <li key={warning}>{warning}</li>
                ))}
              </ul>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-medium">Verified requirement candidates ({verified.length})</h3>
              {activeRun.criteria.smart?.icpIds?.map((id) => (
                <span key={id} className="rounded-full border px-2 py-0.5 text-[10px]">
                  ICP {icpName(id)}
                </span>
              ))}
            </div>
            {verified.length === 0 && (
              <p className="text-xs text-muted-foreground">No entry passed as an explicit requirement yet.</p>
            )}
            {verified.map((candidate) => (
              <CandidateCard
                key={candidate.id}
                candidate={candidate}
                owner={!!data?.owner}
                checked={checked.includes(candidate.id)}
                onCheck={(on) =>
                  setChecked((current) => (on ? [...current, candidate.id] : current.filter((id) => id !== candidate.id)))
                }
                onReview={() => openReview(candidate)}
                onReject={() => reject(candidate)}
                onAccept={() => accept(candidate)}
                remote={marketScope !== "domestic"}
                targetLocation={location}
              />
            ))}

            <h3 className="pt-2 text-sm font-medium">Inferred potential customers ({inferred.length})</h3>
            <p className="text-xs text-muted-foreground">
              These match your product or keywords but do not show explicit buying intent. They are not requirements.
            </p>
            {inferred.map((candidate) => (
              <CandidateCard
                key={candidate.id}
                candidate={candidate}
                owner={!!data?.owner}
                checked={checked.includes(candidate.id)}
                onCheck={(on) =>
                  setChecked((current) => (on ? [...current, candidate.id] : current.filter((id) => id !== candidate.id)))
                }
                onReview={() => openReview(candidate)}
                onReject={() => reject(candidate)}
                onAccept={() => accept(candidate)}
                remote={marketScope !== "domestic"}
                targetLocation={location}
              />
            ))}

            {rejectedCandidates.length > 0 && (
              <details className="rounded-md border border-border p-3" data-testid="smart-rejected-reviewed">
                <summary className="cursor-pointer text-xs font-medium">
                  Rejected after review ({rejectedCandidates.length})
                </summary>
                <ul className="mt-2 space-y-1 text-xs text-muted-foreground">
                  {rejectedCandidates.map((candidate) => (
                    <li key={candidate.id}>
                      {candidate.company || "Unknown company"} · {candidate.title} · rejected by reviewer
                    </li>
                  ))}
                </ul>
              </details>
            )}

            <details className="rounded-md border border-border p-3" data-testid="smart-rejected">
              <summary className="cursor-pointer text-xs font-medium">
                Filtered out automatically ({rejected.length}) - expand to see why
              </summary>
              <p className="mt-1 text-[11px] text-muted-foreground">
                These entries did not pass qualification for the selected ICP. Nothing below was imported
                into your CRM.
              </p>
              {!!Object.keys(activeRun.criteria.diagnostics?.rejected ?? {}).length && (
                <p className="mt-2 flex flex-wrap gap-1 text-[11px] text-muted-foreground">
                  {Object.entries(activeRun.criteria.diagnostics?.rejected ?? {}).map(([reason, count]) => (
                    <span key={reason} className="rounded-full border px-2 py-0.5">
                      {reason} · {count}
                    </span>
                  ))}
                </p>
              )}
              <ul className="mt-3 space-y-2">
                {rejected.slice(0, 100).map((item, index) => (
                  <li
                    key={`${item.title}-${index}`}
                    className="space-y-1 rounded-md border border-border/70 bg-background/40 p-2.5"
                    data-rejected-item
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="min-w-0 truncate text-xs font-medium text-foreground">
                        {item.company || "Unknown company"}
                      </p>
                      <span className="shrink-0 rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[10px] font-medium text-amber-800 dark:border-amber-900/50 dark:bg-amber-900/20 dark:text-amber-200">
                        {item.reject ?? "rejected"}
                      </span>
                    </div>
                    <p className="line-clamp-2 text-xs text-foreground/90">{item.title}</p>
                    <p className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-muted-foreground">
                      <span>Score {item.score ?? "-"}</span>
                      <span>Product: {item.product ?? "none"}</span>
                      <span>{item.extraction === "local_ai" ? "Local AI + deterministic" : "Deterministic extraction"}</span>
                    </p>
                    {!!item.reasons?.length && (
                      <p className="line-clamp-3 text-[11px] leading-relaxed text-muted-foreground">
                        {item.reasons.slice(0, 3).join(" · ")}
                      </p>
                    )}
                    {item.url?.startsWith("https://") && (
                      <a
                        href={item.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-block text-[11px] underline"
                      >
                        Open source ↗
                      </a>
                    )}
                  </li>
                ))}
              </ul>
            </details>

            {duplicates.length > 0 && (
              <details className="rounded-md border border-border p-3" data-testid="smart-duplicates">
                <summary className="cursor-pointer text-xs font-medium">Duplicates skipped ({duplicates.length})</summary>
                <ul className="mt-3 space-y-2">
                  {duplicates.map((item, index) => (
                    <li
                      key={index}
                      className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 rounded-md border border-border/70 bg-background/40 px-2.5 py-2"
                    >
                      <span className="text-xs font-medium">{item.company}</span>
                      <span className="text-[11px] text-muted-foreground">{item.reason}</span>
                    </li>
                  ))}
                </ul>
              </details>
            )}

            {checked.length > 0 && data?.owner && (
              <div className="flex flex-wrap gap-2">
                <Button type="button" size="sm" variant="outline" disabled={busyAction} onClick={batchReject}>
                  Reject selected ({checked.length})
                </Button>
              </div>
            )}
            {nextPending && (
              <Button type="button" size="sm" variant="outline" onClick={() => openReview(nextPending)}>
                Review next pending
              </Button>
            )}
          </div>
        )}

        {review && reviewForm && (
          <div id="smart-review" className="space-y-3 rounded-md border border-primary/30 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-medium">
                Review requirement · {review.company || "Unknown company"} · {review.score}/100 ·{" "}
                {classificationLabel(review.classification)}
              </h3>
              <div className="flex gap-2">
                <a href={review.url} target="_blank" rel="noopener noreferrer" className="text-xs underline">
                  Open original source
                </a>
                <Button type="button" size="sm" variant="ghost" onClick={() => { setReview(null); setReviewForm(null); }}>
                  Close
                </Button>
              </div>
            </div>
            {!!review.reasons?.length && (
              <ul className="list-disc space-y-0.5 pl-5 text-xs text-muted-foreground">
                {review.reasons.map((reason) => (
                  <li key={reason}>{reason}</li>
                ))}
              </ul>
            )}
            {!!review.missing?.length && (
              <p className="text-xs text-amber-700">Missing information: {review.missing.join(", ")}</p>
            )}
            {review.draft?.extraction && (
              <p className="text-xs text-muted-foreground">
                Facts extracted:{" "}
                {review.draft.extraction === "local_ai"
                  ? "deterministic + grounded local AI"
                  : "deterministic"}
              </p>
            )}
            {!!review.draft?.warnings?.length && (
              <ul className="list-disc space-y-0.5 pl-5 text-xs text-amber-700">
                {review.draft.warnings.slice(0, 4).map((warning) => (
                  <li key={warning}>{warning}</li>
                ))}
              </ul>
            )}
            <div className="grid gap-3 md:grid-cols-3">
              {(
                [
                  ["company", "Organization"],
                  ["title", "Requirement title"],
                  ["industry", "Buyer industry"],
                  ["location", "Location"],
                  ["url", "Public HTTPS source"],
                  ["published", "Published"],
                  ["deadline", "Closing date"],
                  ["budget", "Published budget"],
                  ["eligibility", "Eligibility"],
                  ["quantity", "Quantity"],
                  ["contactChannel", "Permitted channel"],
                ] as Array<[keyof ReviewForm, string]>
              ).map(([key, label]) => (
                <label key={key} className="space-y-1 text-xs">
                  {label}
                  <Input
                    name={key}
                    type={key === "url" ? "url" : key === "published" || key === "deadline" ? "date" : "text"}
                    value={String(reviewForm[key] ?? "")}
                    onChange={(event) => setReviewForm({ ...reviewForm, [key]: event.target.value })}
                  />
                  {review.draft?.excerpts?.[key === "company" ? "organization" : key === "industry" ? "buyerIndustry" : key === "contactChannel" ? "channel" : key] && (
                    <span className="block text-[10px] text-muted-foreground">
                      Source excerpt:{" "}
                      {review.draft.excerpts[
                        key === "company" ? "organization" : key === "industry" ? "buyerIndustry" : key === "contactChannel" ? "channel" : key
                      ]}
                    </span>
                  )}
                </label>
              ))}
              <label className="space-y-1 text-xs">
                Source type
                <select
                  name="kind"
                  className="block h-10 w-full rounded-md border bg-background px-3"
                  value={reviewForm.kind}
                  onChange={(event) => setReviewForm({ ...reviewForm, kind: event.target.value })}
                >
                  {evidenceKinds.map((kind) => (
                    <option key={kind} value={kind}>
                      {kind}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label className="block space-y-1 text-xs">
              Evidence summary
              <textarea
                name="evidence"
                className="block min-h-[80px] w-full rounded-md border bg-background p-2"
                value={reviewForm.evidence}
                onChange={(event) => setReviewForm({ ...reviewForm, evidence: event.target.value })}
              />
            </label>
            <div className="flex flex-wrap gap-3 text-xs">
              <label className="flex items-center gap-1">
                <input
                  type="checkbox"
                  name="explicit"
                  checked={reviewForm.explicit}
                  onChange={(event) => setReviewForm({ ...reviewForm, explicit: event.target.checked })}
                />
                The buyer explicitly requested this work
              </label>
              <label className="flex items-center gap-1">
                <input
                  type="checkbox"
                  name="withdrawn"
                  checked={reviewForm.withdrawn}
                  onChange={(event) => setReviewForm({ ...reviewForm, withdrawn: event.target.checked })}
                />
                Cancelled or withdrawn
              </label>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="sm" variant="outline" disabled={aiBusy} onClick={localAi}>
                {aiBusy ? "Extracting with local AI…" : "Extract with local AI"}
              </Button>
              <Button type="button" size="sm" variant="outline" disabled={busyAction} onClick={() => reject(review)}>
                Reject
              </Button>
              {data?.owner && review.reviewStatus === "pending" && (
                <Button id="smart-approve" type="button" size="sm" disabled={busyAction} onClick={approve}>
                  Approve evidence
                </Button>
              )}
              {review.reviewStatus === "approved" && !review.existingLead && (
                <Button type="button" size="sm" variant="outline" disabled={busyAction} onClick={() => accept(review)}>
                  Add to lead workflow
                </Button>
              )}
            </div>
            {(review.reviewStatus === "approved" || review.reviewStatus === "in_crm") && (
              <div className="space-y-2 rounded border border-border p-3" data-testid="proposal-panel">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-medium">Proposal draft</p>
                  <Button type="button" size="sm" variant="outline" disabled={proposalBusy} onClick={prepareProposalDraft}>
                    {proposalBusy ? "Preparing…" : "Prepare proposal draft"}
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground">
                  Deterministic draft from your approved catalogue and this source. Nothing is submitted or
                  sent; edit freely and approve manually before any external use.
                </p>
                {proposalError && (
                  <p role="alert" className="text-xs text-destructive">
                    {proposalError}
                  </p>
                )}
                {proposal && (
                  <div className="space-y-2 text-xs">
                    {!!proposal.capabilities?.length && (
                      <p>
                        <span className="font-medium">Matched capabilities:</span>{" "}
                        {proposal.capabilities.map((c: { name: string }) => c.name).join(", ")}
                      </p>
                    )}
                    {!!proposal.eligibility?.notEstablished?.length && (
                      <p className="text-amber-700">
                        Not established: {proposal.eligibility.notEstablished.join(", ")}
                      </p>
                    )}
                    <label className="block space-y-1">
                      Editable draft text (local copy — not saved or sent)
                      <textarea
                        className="block min-h-[140px] w-full rounded-md border bg-background p-2"
                        value={proposalText}
                        onChange={(event) => setProposalText(event.target.value)}
                      />
                    </label>
                    <p className="text-muted-foreground">{proposal.disclaimer}</p>
                  </div>
                )}
              </div>
            )}
            {aiNotice && <p className="text-xs text-muted-foreground">{aiNotice}</p>}
            <label className="flex items-start gap-2 text-xs">
              <input
                type="checkbox"
                name="authorized"
                checked={reviewForm.authorized}
                onChange={(event) => setReviewForm({ ...reviewForm, authorized: event.target.checked })}
              />{" "}
              I verified the original source and have permission to store and use these facts.
            </label>
            {reviewError && (
              <p role="alert" className="text-xs text-destructive">
                {reviewError}
              </p>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

type WebsiteObservation = {
  url: string;
  finalUrl?: string;
  available?: boolean;
  fetchedAt?: string | null;
  scores?: { performance: number | null; accessibility: number | null; bestPractices: number | null; seo: number | null };
  metrics?: { lcpMs: number | null; tbtMs: number | null; clsMilli: number | null; ttfbMs: number | null };
  audits?: Array<{ id: string; title: string; score: number | null; displayValue: string | null }>;
  error?: string | null;
};

/**
 * Local Lighthouse website check (M03): enqueues a website.lighthouse job
 * for this candidate's public HTTPS website and shows the worker's factual
 * observations. A low score is an observation, never buying intent.
 */
function WebsiteCheck({ url }: { url: string }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [result, setResult] = useState<WebsiteObservation | null>(null);
  const [error, setError] = useState<string | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => () => {
    if (timerRef.current) clearInterval(timerRef.current);
  }, []);

  const start = async () => {
    setError(null);
    setResult(null);
    setBusy("Queued - waiting for local worker");
    try {
      const res = await fetch("/api/v1/research/website-jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url, authorized: true }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.error?.message || "Could not queue the website check");
      const jobId = json.jobId as string;
      if (timerRef.current) clearInterval(timerRef.current);
      timerRef.current = setInterval(async () => {
        try {
          const pollRes = await fetch(`/api/v1/jobs/${jobId}`, { cache: "no-store" });
          const pollJson = await pollRes.json().catch(() => null);
          const status = pollJson?.job?.status;
          if (status === "completed") {
            if (timerRef.current) clearInterval(timerRef.current);
            setBusy(null);
            setResult((pollJson?.researchRun?.results?.[0] as WebsiteObservation) ?? null);
          } else if (status === "failed" || status === "cancelled" || status === "dead_letter") {
            if (timerRef.current) clearInterval(timerRef.current);
            setBusy(null);
            setError(pollJson?.job?.error || "Website analysis did not complete.");
          } else if (status === "running") {
            setBusy("Analyzing locally…");
          }
        } catch {
          /* transient poll failure: next tick retries */
        }
      }, 5000);
    } catch (err) {
      setBusy(null);
      setError(err instanceof Error ? err.message : "Could not queue the website check");
    }
  };

  const scoreLabel = (label: string, value: number | null | undefined) =>
    `${label} ${value === null || value === undefined ? "n/a" : value}`;

  return (
    <span className="inline-flex flex-col gap-1">
      <Button
        type="button"
        size="sm"
        variant="outline"
        data-testid="website-check"
        disabled={busy !== null}
        onClick={start}
      >
        {busy ? busy : "Check website (local Lighthouse)"}
      </Button>
      {error && (
        <span role="alert" className="text-xs text-destructive">
          {error}
        </span>
      )}
      {result && (
        <span className="block space-y-0.5 text-xs text-muted-foreground" data-testid="website-result">
          {result.available ? (
            <>
              <span className="block">
                {scoreLabel("Performance", result.scores?.performance)} ·{" "}
                {scoreLabel("Accessibility", result.scores?.accessibility)} ·{" "}
                {scoreLabel("Best practices", result.scores?.bestPractices)} · {scoreLabel("SEO", result.scores?.seo)}
                {result.fetchedAt ? ` · checked ${new Date(result.fetchedAt).toLocaleString()}` : ""}
              </span>
              <span className="block">
                LCP {result.metrics?.lcpMs ?? "n/a"}ms · TBT {result.metrics?.tbtMs ?? "n/a"}ms · CLS{" "}
                {result.metrics?.clsMilli !== null && result.metrics?.clsMilli !== undefined
                  ? result.metrics.clsMilli / 1000
                  : "n/a"}{" "}
                · TTFB {result.metrics?.ttfbMs ?? "n/a"}ms
              </span>
              {(result.audits ?? []).filter((a) => a.score !== null && a.score < 100).slice(0, 3).map((a) => (
                <span key={a.id} className="block text-amber-700">
                  {a.title}
                  {a.displayValue ? ` (${a.displayValue})` : ""}
                </span>
              ))}
            </>
          ) : (
            <span className="block">Website could not be loaded{result.error ? `: ${result.error}` : ""}.</span>
          )}
          <span className="block">Website observation only - not a confirmed buying requirement.</span>
        </span>
      )}
    </span>
  );
}

function CandidateCard({
  candidate,
  owner,
  checked,
  onCheck,
  onReview,
  onReject,
  onAccept,
  remote,
  targetLocation,
}: {
  candidate: SmartCandidate;
  owner: boolean;
  checked: boolean;
  onCheck: (checked: boolean) => void;
  onReview: () => void;
  onReject: () => void;
  onAccept: () => void;
  remote: boolean;
  targetLocation: string;
}) {
  const mode = opportunityMode(candidate, { remote, targetLocation });
  const product = candidate.rankings?.[0]?.product ?? "No product";
  const matches = candidate.rankings?.[0]?.matches ?? [];
  const sourceMeta = candidate.draft?.sourceMeta;
  return (
    <div
      className="space-y-1 rounded-md border border-border p-3"
      data-smart-candidate={candidate.id}
      data-classification={candidate.classification}
      data-company={candidate.company}
      data-source={sourceMeta ? "overture_places" : "evidence"}
      data-mode={mode}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="flex items-center gap-2 text-sm font-medium">
          {candidate.reviewStatus === "pending" && owner && (
            <input
              type="checkbox"
              checked={checked}
              aria-label={`Select ${candidate.company}`}
              onChange={(event) => onCheck(event.target.checked)}
            />
          )}
          {candidate.company || "Unknown company"} · {candidate.score}/100
        </label>
        <span className="rounded-full border px-2 py-0.5 text-[10px]">{reviewStatusLabel(candidate.reviewStatus)}</span>
      </div>
      <p className="text-sm">{candidate.title}</p>
      <p className="text-xs text-muted-foreground">
        {classificationLabel(candidate.classification)} · product {product}
        {matches.length ? ` (${matches.slice(0, 3).join(", ")})` : ""} · location{" "}
        {candidate.location || "unknown"} · closing {candidate.deadline ?? "unknown"} ·{" "}
        {BUSINESS_OPPORTUNITY_LABELS[mode]}
      </p>
      {!!candidate.reasons?.length && (
        <p className="text-xs text-muted-foreground">{candidate.reasons.slice(0, 4).join(" · ")}</p>
      )}
      {sourceMeta && (
        <div className="space-y-0.5 text-xs text-muted-foreground" data-testid="overture-candidate-meta">
          <p>
            Category: {sourceMeta.category ? sourceMeta.category.replace(/_/g, " ") : "unknown"} · Website:{" "}
            {sourceMeta.website ? (
              <a href={sourceMeta.website} target="_blank" rel="noopener noreferrer" className="underline">
                {sourceMeta.website}
              </a>
            ) : (
              "not listed"
            )}
          </p>
          <p>
            Overture release {sourceMeta.datasetRelease ?? "unknown"} · source{" "}
            {sourceMeta.provider ?? "unknown"}/{sourceMeta.dataset ?? "unknown"}
            {sourceMeta.license ? ` (${sourceMeta.license})` : ""} · confidence{" "}
            {sourceMeta.confidence ?? "unknown"} · {sourceMeta.attribution}
          </p>
          <p>
            Suggested next action: human review of this directory listing — verify the business and any
            need before outreach. No buying intent is implied.
          </p>
          {typeof candidate.draft?.preliminaryScore === "number" && (
            <p>
              Preliminary score {candidate.draft.preliminaryScore}/100 → final score {candidate.score}/100
              after evidence re-evaluation
            </p>
          )}
          {!!candidate.draft?.websiteObservation && (
            <p data-testid="candidate-website-observation">{candidate.draft.websiteObservation}</p>
          )}
        </div>
      )}
      {!!candidate.missing?.length && (
        <p className="text-xs text-amber-700">Missing information: {candidate.missing.join(", ")}</p>
      )}
      <div className="flex flex-wrap gap-2 pt-1">
        <a href={candidate.url} target="_blank" rel="noopener noreferrer" className="text-xs underline">
          Open original source
        </a>
        <Button type="button" size="sm" variant="outline" onClick={onReview}>
          Review requirement
        </Button>
        {candidate.url.startsWith("https://") && <WebsiteCheck url={candidate.url} />}
        {owner && candidate.reviewStatus === "pending" && (
          <Button type="button" size="sm" variant="outline" onClick={onReject}>
            Reject
          </Button>
        )}
        {candidate.reviewStatus === "approved" && !candidate.existingLead && (
          <Button type="button" size="sm" onClick={onAccept}>
            Add to lead workflow
          </Button>
        )}
      </div>
    </div>
  );
}
