"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { appConfirm } from "@/components/app-dialogs";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { csvHeaders } from "@/lib/ai/discovery-import";
import { formatIndustry } from "@/lib/industry";
import {
  evidenceKinds,
  type SourceKind,
  type Search,
  type Template,
  type Strategy,
} from "@/lib/ai/discovery-strategy";

const endpoint = "/api/v1/research/discovery";
const split = (s: string) =>
  s
    .split(",")
    .map((v) => v.trim())
    .filter(Boolean);
const selectClass = "block h-10 w-full rounded-md border bg-background px-3";
const locationText = (location: { city?: string; state?: string; country?: string; locality?: string }) =>
  [location.locality, location.city, location.state, location.country].filter(Boolean).join(", ");
// Display labels are Title Case (RFP/CSV stay acronyms); stored values stay lowercase.
const ACRONYMS = new Set(["rfp", "rfq", "csv", "erp", "crm", "ai", "it", "api", "seo"]);
const titleCase = (value: string) =>
  String(value)
    .split(" ")
    .map((word) =>
      ACRONYMS.has(word.toLowerCase())
        ? word.toUpperCase()
        : word.charAt(0).toUpperCase() + word.slice(1)
    )
    .join(" ");
const blank: Search = {
  mode: "requirement",
  products: [],
  location: "",
  buyer: "",
  keywords: [],
  exclude: [],
  limit: 5,
  minimum: 35,
  icpIds: [],
};
type Run = {
  id: string;
  status: string;
  error: string | null;
  foundCount: number;
  createdCount: number;
  results: Array<{
    id: string;
    title: string;
    company: string;
    score: number;
    url: string;
    existingLead?: boolean;
    evidence: string;
    breakdown: Record<string, number>;
    rankings: Array<{ product: string; matches: string[] }>;
    classification: string;
    deadline?: string;
    reasons?: string[];
    missing?: string[];
  }>;
  criteria: {
    diagnostics: {
      mode: string;
      qualified: number;
      rejected: Record<string, number>;
      duplicates?: Array<{ id: string; company: string; reason: string }>;
      checkedAt: string;
    };
  };
};
type IcpProfile = {
  id: string;
  name: string;
  version: number;
  status: string;
  targetIndustries?: string[];
  locations?: Array<{ city?: string; state?: string; country?: string; locality?: string }>;
  problems?: string[];
  requirements?: string[];
  positiveKeywords?: string[];
  negativeKeywords?: string[];
  intentSignals?: string[];
  scoreThreshold?: number;
  products?: string[];
};
type ExtractedField = {
  value: string | null;
  kind: "verified_source" | "inferred" | "missing" | "conflict";
  excerpt?: string | null;
  alternatives?: Array<{ value: string; excerpt: string }>;
};
type ExtractionResult = {
  data?: Record<string, ExtractedField | undefined>;
  autoFilled?: string[];
  needsReview?: string[];
  warnings?: string[];
  engine?: "deterministic" | "local_ai";
  modelKey?: string;
  aiNotice?: string;
  note?: string;
  document?: { name: string; format: string; bytes: number; characters: number };
  source?: { finalUrl: string; contentType: string; bytes: number; characters: number };
  _stamp?: string;
};
type FeedEntry = {
  id: string;
  title: string;
  url: string;
  summary: string;
  published?: string;
  feedUrl: string;
};
type FeedResult = {
  feed: {
    finalUrl: string;
    contentType: string;
    bytes: number;
    format: "rss" | "atom" | "json";
    count: number;
    skipped: number;
  };
  entries: FeedEntry[];
  warnings: string[];
};
type Data = {
  scope: string;
  website?: string;
  feedback: Record<string, { relevant: number; irrelevant: number }>;
  profile?: Strategy;
  draft?: Strategy;
  templates: Template[];
  offers: string[];
  owner: boolean;
  industry: string;
  count: number;
  campaigns: Array<{ id: string; name: string }>;
  plans: Array<{ id: string; name: string; search: Search }>;
  runs: Run[];
};
function list(value: FormDataEntryValue | null) {
  return split(String(value ?? ""));
}
function Products({
  items,
  selected,
  onChange,
}: {
  items: string[];
  selected: string[];
  onChange: (v: string[]) => void;
}) {
  return (
    <div className="flex flex-wrap gap-3">
      {items.map((item) => (
        <label key={item}>
          <input
            type="checkbox"
            checked={selected.includes(item)}
            onChange={(e) =>
              onChange(e.target.checked ? [...selected, item] : selected.filter((x) => x !== item))
            }
          />{" "}
          {item}
        </label>
      ))}
    </div>
  );
}
export function DiscoveryWorkbench() {
  const [data, setData] = useState<Data>();
  const [review, setReview] = useState<{
    mentioned: string[];
    unconfirmed: string[];
    signals: string[];
    suggestions: { type: string; name: string; price?: string; currency?: string; availability?: string }[];
  }>();
  const [error, setError] = useState(false);
  const [tab, setTab] = useState("Profile");
  const [busy, setBusy] = useState(false);
  const [products, setProducts] = useState<string[]>([]);
  const [approvedIcps, setApprovedIcps] = useState<IcpProfile[]>([]);
  const [search, setSearch] = useState<Search>(blank);
  const searchRestoredRef = useRef(false);
  const [queries, setQueries] = useState<string[]>([]);
  const [planName, setPlanName] = useState("");
  const load = useCallback(async (previousVersion?:string, initial = false) => {
    const res = await fetch(endpoint, { cache: "no-store" });
    if (!res.ok) throw new Error("Could not load discovery.");
    const next: Data = await res.json();
    setData(next);
    if (initial || previousVersion !== next.profile?.version) {
      setQueries([]);
      setTab(next.profile ? "Search" : "Profile");
      setProducts(next.draft?.products ?? next.profile?.products ?? []);
      if (next.profile)
        setSearch({
          ...blank,
          mode: next.profile.template.modes.includes("requirement")
            ? "requirement"
            : next.profile.template.modes[0],
        });
    }
  }, []);
  useEffect(() => {
    load(undefined,true).catch(() => setError(true));
  }, [load]);
  // Persist Advanced Search selections per workspace + profile version so a
  // refresh does not silently roll the search form back to blanks.
  const searchStorageKey = data?.scope
    ? `discovery-workbench-search:${data.scope}:${data?.profile?.version ?? "none"}`
    : null;
  useEffect(() => {
    if (!searchStorageKey || searchRestoredRef.current) return;
    searchRestoredRef.current = true;
    try {
      const raw = localStorage.getItem(searchStorageKey);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Partial<Search>;
      if (parsed && typeof parsed === "object") setSearch({ ...blank, ...parsed });
    } catch {}
  }, [searchStorageKey]);
  useEffect(() => {
    if (!searchStorageKey || !searchRestoredRef.current) return;
    try { localStorage.setItem(searchStorageKey, JSON.stringify(search)); } catch {}
  }, [searchStorageKey, search]);
  // Approved ICP profiles available to this workspace (selection is optional).
  useEffect(() => {
    fetch("/api/v1/icps", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        const rows = Array.isArray(json?.data) ? json.data : [];
        setApprovedIcps(rows.filter((icp: { status?: string }) => icp.status === "approved"));
      })
      .catch(() => setApprovedIcps([]));
  }, []);
  async function submit(action: string, params: Record<string, unknown>, after?: () => void) {
    if (busy) return;
    setBusy(true);
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, ...params, scope: data?.scope, version: data?.profile?.version }),
      });
      const out = await res.json();
      if (!res.ok) throw new Error(out.error?.message ?? "Request failed");
      if (action === "website") {
        setReview(out);
        return;
      }
      if (action === "preview") {
        setQueries(out.queries);
        return;
      }
      await load(data?.profile?.version);
      if (action === "approve" || action === "draft") {
        window.dispatchEvent(new Event("discovery-profile-updated"));
      }
      if (action === "search") setTab("Results");
      if (action === "approve") setTab("Evidence");
      after?.();
      toast.success(
        action === "search"
          ? "Search history updated"
          : action === "accept"
            ? "Lead added for manual review"
            : "Saved",
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not confirm save");
    } finally {
      setBusy(false);
    }
  }
  if (error)
    return <p role="alert">Evidence search is unavailable. Check your workspace and permissions.</p>;
  if (!data) return <p>Loading discovery settings…</p>;
  const { profile, runs } = data;
  const initial = data.draft ?? profile;
  const template = data.templates.find((t) => t.industry === data.industry);
  const allowed = (profile?.template.sources ?? evidenceKinds).filter(
    (k) =>
      (!profile?.sources || profile.sources.includes(k)) &&
      (!template?.sources || template.sources.includes(k)),
  );
  const update = (change: Partial<Search>) => {
    setSearch({ ...search, ...change });
    setQueries([]);
  };
  const selectedIcp = approvedIcps.find((icp) => (search.icpIds ?? []).includes(icp.id));
  const applyIcpPreview = (icp: IcpProfile) => {
    const products = (icp.products ?? []).filter((product) => profile?.products.includes(product));
    const locations = (icp.locations ?? []).map(locationText).filter(Boolean);
    update({
      products: products.length ? products : search.products,
      buyer: icp.targetIndustries?.[0] ? formatIndustry(icp.targetIndustries[0]) : search.buyer,
      location: locations[0] ?? search.location,
      keywords: Array.from(new Set([...search.keywords, ...(icp.positiveKeywords ?? [])])).slice(0, 20),
      exclude: Array.from(new Set([...search.exclude, ...(icp.negativeKeywords ?? [])])).slice(0, 20),
      minimum: Math.max(search.minimum, icp.scoreThreshold ?? 0),
    });
    toast.success(`Preview applied from ${icp.name} v${icp.version}. Review before searching.`);
  };
  return (
    <Card className="border-primary/40">
      <CardHeader className="space-y-3">
        <CardTitle>Evidence search</CardTitle>
        <p className="text-sm text-muted-foreground">
          Free only · {data.count} reviewed sources · no provider calls or outreach. Search your company’s
          approved records here. Approving this profile restricts remote AI and discovery for the company.
        </p>
        <div className="flex flex-wrap gap-2">
          {["Profile", "Evidence", "Search", "Results"].map((t) => (
            <Button
              key={t}
              size="sm"
              disabled={busy}
              variant={t === tab ? "default" : "outline"}
              onClick={() => setTab(t)}
            >
              {t}
            </Button>
          ))}
        </div>
      </CardHeader>
      <CardContent>
        <fieldset disabled={busy} className="space-y-4 text-sm">
          {tab === "Profile" && data.owner && data.website && (
            <details>
              <summary>Check your website against your catalogue</summary>
              <form
                className="space-y-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget);
                  submit("website", {
                    page: f.get("page"),
                    excerpt: f.get("excerpt"),
                    confirm: f.has("confirm"),
                  });
                }}
              >
                <label>
                  Official page
                  <Input required type="url" name="page" defaultValue={data.website} />
                </label>
                <textarea
                  className="w-full rounded border bg-background p-2"
                  required
                  minLength={30}
                  maxLength={12000}
                  name="excerpt"
                  placeholder="Paste authorized product text or public JSON-LD from this page. Exclude personal data."
                />
                <label className="block">
                  <input type="checkbox" required name="confirm" /> I’m authorized to review this page. No
                  page is fetched or saved.
                </label>
                <Button type="submit">Compare with catalogue</Button>
                {review?.suggestions.map((s, i) => (
                  <p key={i}>
                    {s.type} · {s.name} · {s.price ? [s.currency, s.price].join(" ") : "Price unconfirmed"}{" "}
                    · {s.availability ?? "Availability unconfirmed"}
                  </p>
                ))}
                {review && (
                  <p>
                    Named offers · {review.mentioned.join(", ") || "none"}. Unconfirmed ·{" "}
                    {review.unconfirmed.join(", ") || "none"}. Industry signals ·{" "}
                    {review.signals.join(", ") || "none"}. Review before selecting offers below.
                  </p>
                )}
              </form>
            </details>
          )}
          {tab === "Profile" &&
            (data.owner ? (
              <form
                className="space-y-4"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const form = new FormData(e.currentTarget);
                  const approve =
                    (e.nativeEvent as SubmitEvent).submitter?.getAttribute("value") === "approve";
                  if (
                    approve &&
                    !(await appConfirm(
                      "Approve these offerings and buyer criteria? Free Only will block unverified external AI and discovery costs for this company, including scheduled jobs. Local Ollama stays available.",
                    ))
                  )
                    return;
                  const icps = products.flatMap((product, i) => {
                    const buyers = list(form.get("buyers-" + i));
                    return buyers.length
                      ? [
                          {
                            product,
                            buyers,
                            keywords: list(form.get("terms-" + i)),
                            exclude: list(form.get("avoid-" + i)),
                          },
                        ]
                      : [];
                  });
                  const fields = {
                    icps,
                    scheduled: form.has("scheduled"),
                    sources: form.getAll("sources"),
                    objective: form.get("objective") || undefined,
                    requireExplicit: form.has("requireExplicit"),
                    minimum: Number(form.get("minimum")),
                    industry: form.get("industry"),
                    products,
                    buyers: list(form.get("buyers")),
                    locations: list(form.get("locations")),
                    keywords: list(form.get("keywords")),
                    exclude: list(form.get("exclude")),
                    notes: form.get("notes"),
                  };
                  await submit(approve ? "approve" : "draft", { profile: fields, confirm: approve });
                }}
              >
                <p>
                  Review your{" "}
                  <a href="/company" className="underline">
                    company catalogue
                  </a>
                  . Select only offers you are authorized and ready to provide. An approved version stays
                  fixed until you approve a replacement.
                </p>
                <label className="block">
                  Seller industry
                  <select
                    required
                    name="industry"
                    className={selectClass}
                    defaultValue={initial?.industry ?? data.industry ?? ""}
                  >
                    <option value="">Select industry</option>
                    {data.templates
                      .filter((t) => t.industry === data.industry)
                      .map((t) => (
                        <option key={t.industry} value={t.industry}>
                          {t.name}
                        </option>
                      ))}
                  </select>
                </label>
                <label className="block">
                  Discovery objective
                  <Input name="objective" maxLength={300} defaultValue={initial?.objective ?? template?.objective} />
                </label>
                <Products items={data.offers} selected={products} onChange={setProducts} />
                {products.map((p, i) => {
                  const icp = initial?.icps?.find((x) => x.product === p);
                  return (
                    <details key={p} className="space-y-3 rounded-md border border-border p-3">
                      <summary className="mb-1 cursor-pointer text-sm font-medium">{p} · optional ideal customer profile</summary>
                      <label className="block text-xs font-medium text-foreground">
                        Buyer industries (comma separated)
                        <Input
                          name={"buyers-" + i}
                          defaultValue={icp?.buyers.join(", ")}
                          placeholder="e.g. Manufacturing & B2B, Retail"
                        />
                      </label>
                      <label className="block text-xs font-medium text-foreground">
                        Additional buying signals (comma separated)
                        <Input
                          name={"terms-" + i}
                          defaultValue={icp?.keywords.join(", ")}
                          placeholder="e.g. request for quotation"
                        />
                      </label>
                      <label className="block text-xs font-medium text-foreground">
                        Disqualifying terms (comma separated)
                        <Input
                          name={"avoid-" + i}
                          defaultValue={icp?.exclude.join(", ")}
                          placeholder="e.g. job vacancy"
                        />
                      </label>
                    </details>
                  );
                })}
                <label className="block">
                  Minimum score
                  <Input
                    type="number"
                    min={0}
                    max={100}
                    name="minimum"
                    defaultValue={initial?.minimum ?? template?.minimum ?? 0}
                  />
                </label>
                <label className="block">
                  <input
                    type="checkbox"
                    name="requireExplicit"
                    defaultChecked={initial?.requireExplicit ?? template?.requireExplicit}
                  />{" "}
                  Require explicit demand
                </label>
                <label className="block">
                  <input type="checkbox" name="scheduled" defaultChecked={!!initial?.scheduled} /> Review
                  approved requirements on the existing country schedule. Shortlist only.
                </label>
                <p>Permitted evidence types</p>
                <div className="flex flex-wrap gap-3">
                  {(template?.sources ?? evidenceKinds).map((k) => (
                    <label key={k}>
                      <input
                        type="checkbox"
                        name="sources"
                        value={k}
                        defaultChecked={initial?.sources?.includes(k) ?? true}
                      />{" "}
                      {titleCase(k)}
                    </label>
                  ))}
                </div>
                <div className="grid gap-3 md:grid-cols-2">
                  {(["buyers", "locations", "keywords", "exclude"] as const).map((key) => (
                    <label key={key}>
                      {
                        {
                          buyers: "Target industries",
                          locations: "Locations",
                          keywords: "Buying signals",
                          exclude: "Excluded keywords",
                        }[key]
                      }
                      <Input
                        name={key}
                        placeholder="Comma separated"
                        required={key === "buyers" || key === "locations"}
                        defaultValue={initial?.[key]?.join(", ")}
                      />
                    </label>
                  ))}
                </div>
                <label className="block">
                  Ideal customer and qualification notes
                  <Input name="notes" maxLength={750} defaultValue={initial?.notes} />
                </label>
                <div className="flex gap-2">
                  <Button type="submit" value="draft" variant="outline">
                    Save draft
                  </Button>
                  <Button type="submit" value="approve" disabled={!products.length}>
                    Approve free-only profile
                  </Button>
                </div>
              </form>
            ) : (
              <p>
                {profile
                  ? "Approved offerings · " + profile.products.join(", ")
                  : "Ask the Company Owner to approve a discovery profile."}
              </p>
            ))}
          {tab !== "Profile" && !profile && <p>Start with an approved profile.</p>}
          {tab === "Evidence" && profile && data.owner && allowed.includes("csv") && (
            <details>
              <summary>Import reviewed CSV · up to 20 records</summary>
              <p>
                Use this header. Enter true or false for explicit and withdrawn. Dates use YYYY-MM-DD.
                Preserve each original source type in kind.
              </p>
              <code className="break-all">{csvHeaders}</code>
              <form
                className="space-y-3"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const form = e.currentTarget;
                  const file = new FormData(form).get("file");
                  if (!(file instanceof File) || file.size > 100000)
                    return toast.error("Choose a CSV up to 100 KB");
                  await submit("csv", { csv: await file.text(), confirm: true }, () => form.reset());
                }}
              >
                <Input required type="file" accept=".csv,text/csv" name="file" />
                <label className="block">
                  <input type="checkbox" required /> I verified each organization and source and have
                  permission to store these facts.
                </label>
                <Button type="submit">Import reviewed records</Button>
              </form>
            </details>
          )}
          {tab === "Evidence" && profile && data.owner && <EvidenceAutoFill />}
          {tab === "Evidence" &&
            profile &&
            (data.owner ? (
              <form
                id="evidence-form"
                className="space-y-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  const form = e.currentTarget;
                  const values = new FormData(form);
                  const item = Object.fromEntries(
                    Array.from(values.entries()).filter(([k, v]) => !k.startsWith("field-") && !!v),
                  );
                  const attributes = Object.fromEntries(
                    profile.template.fields.flatMap((key, i) => {
                      const value = values.get("field-" + i);
                      return value ? [[key, value]] : [];
                    }),
                  );
                  submit(
                    "evidence",
                    {
                      entries: [
                        {
                          ...item,
                          attributes,
                          explicit: values.has("explicit"),
                          authorized: values.has("authorized"),
                          withdrawn: values.has("withdrawn"),
                        },
                      ],
                    },
                    () => form.reset(),
                  );
                }}
              >
                <p>
                  Record a permitted source you reviewed. Use organization-level evidence only. A website
                  observation alone cannot establish buying intent.
                </p>
                <div className="grid gap-3 md:grid-cols-3">
                  <label>
                    Source type
                    <select
                      name="kind"
                      className={selectClass}
                      onChange={(e) => {
                        e.currentTarget.dataset.manual = "true";
                      }}
                    >
                      {allowed
                        .filter((k) => k !== "csv")
                        .map((k) => (
                          <option key={k} value={k}>
                            {titleCase(k)}
                          </option>
                        ))}
                    </select>
                  </label>
                  {Object.entries({
                    company: "Organization",
                    industry: "Buyer industry",
                    location: "Location",
                    url: "Public HTTPS source",
                    title: "Requirement title",
                    published: "Published",
                    deadline: "Closing date",
                    budget: "Published budget",
                    quantity: "Quantity",
                    eligibility: "Eligibility",
                    contactChannel: "Permitted channel",
                  }).map(([key, label]) => (
                    <label key={key}>
                      {label}
                      <Input
                        name={key}
                        required={["company", "industry", "location", "url", "title"].includes(key)}
                        type={
                          key === "url" ? "url" : ["published", "deadline"].includes(key) ? "date" : "text"
                        }
                      />
                    </label>
                  ))}
                  {profile.template.fields.map((key, i) => (
                    <label key={i}>
                      {key}
                      <Input name={"field-" + i} />
                    </label>
                  ))}
                </div>
                <label className="block">
                  Evidence summary
                  <textarea
                    required
                    minLength={15}
                    maxLength={1800}
                    name="evidence"
                    className="block w-full rounded-md border bg-background p-3"
                  />
                </label>
                <label className="block">
                  <input type="checkbox" name="explicit" /> The buyer explicitly requested this work.
                </label>
                <label className="block">
                  <input type="checkbox" name="withdrawn" /> Cancelled or withdrawn
                </label>
                <label className="block">
                  <input type="checkbox" name="authorized" required /> I verified the source and have
                  permission to store and use these facts.
                </label>
                <Button type="submit">Add reviewed evidence</Button>
              </form>
            ) : (
              <p>Only a Company Owner can approve source evidence.</p>
            ))}
          {tab === "Search" && profile && (
            <>
              <p>
                {profile.template.name} · {profile.buyers.join(", ")} · {profile.locations.join(", ")}.
                Select offers or use all approved offers.
              </p>
              <Products
                items={profile.products}
                selected={search.products}
                onChange={(products) => update({ products })}
              />
              <div className="space-y-1.5">
                <p className="text-sm font-medium">Ideal Customer Profiles</p>
                {approvedIcps.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    No approved ICP profiles. Approve one on the ICP Profiles page.
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {approvedIcps.map((icp) => (
                      <label
                        key={icp.id}
                        className="flex cursor-pointer items-center gap-1.5 rounded-md border px-2 py-1 text-xs"
                      >
                        <input
                          type="checkbox"
                          checked={(search.icpIds ?? []).includes(icp.id)}
                          onChange={(event) => {
                            const current = search.icpIds ?? [];
                            update({
                              icpIds: event.target.checked
                                ? [...current, icp.id].slice(0, 5)
                                : current.filter((id) => id !== icp.id),
                            });
                          }}
                        />
                        {icp.name}
                      </label>
                    ))}
                  </div>
                )}
                <p className="text-[11px] text-muted-foreground">
                  Approved profiles fill buyer, location, keywords and products where you left them
                  empty. The exact profile version is recorded on the search run.
                </p>
                {selectedIcp && (
                  <div className="space-y-2 rounded-md border border-border p-3 text-xs" data-testid="icp-search-preview">
                    <p className="font-medium">
                      Preview · {selectedIcp.name} v{selectedIcp.version}
                    </p>
                    <p>Products and services: {(selectedIcp.products ?? []).join(", ") || "None"}</p>
                    <p>
                      Target buyer industries:{" "}
                      {(selectedIcp.targetIndustries ?? []).map(formatIndustry).join(", ") || "None"}
                    </p>
                    <p>
                      Target locations:{" "}
                      {(selectedIcp.locations ?? []).map(locationText).filter(Boolean).join("; ") || "None"}
                    </p>
                    <p>Customer problems: {(selectedIcp.problems ?? []).join(", ") || "None"}</p>
                    <p>Positive keywords: {(selectedIcp.positiveKeywords ?? []).join(", ") || "None"}</p>
                    <p>Negative keywords: {(selectedIcp.negativeKeywords ?? []).join(", ") || "None"}</p>
                    <p>Buying intent signals: {(selectedIcp.intentSignals ?? []).join(", ") || "None"}</p>
                    <p>Qualification threshold: {selectedIcp.scoreThreshold ?? 0}/100</p>
                    <p className="text-muted-foreground">
                      Preview does not modify the approved ICP. Applying fills this search only; review
                      before executing.
                    </p>
                    <Button type="button" size="sm" variant="outline" onClick={() => applyIcpPreview(selectedIcp)}>
                      Apply preview to search fields
                    </Button>
                  </div>
                )}
              </div>
              <div className="grid gap-3 md:grid-cols-3">
                <label>
                  Evidence source
                  <select
                    className={selectClass}
                    value={search.sources && search.sources.length>1?"filtered":search.sources?.[0] ?? ""}
                    onChange={(e) =>
                      update({ sources: e.target.value ? [e.target.value as SourceKind] : undefined })
                    }
                  >
                    <option value="">All permitted</option>
                  {search.sources && search.sources.length>1 && <option value="filtered" disabled>{search.sources.join(", ")}</option>}
                    {allowed.map((k) => (
                      <option key={k}>{titleCase(k)}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Search mode
                  <select
                    className={selectClass}
                    value={search.mode}
                    onChange={(e) => update({ mode: e.target.value as Search["mode"] })}
                  >
                    {profile.template.modes.map((m) => (
                      <option key={m}>{titleCase(m)}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Buyer industry
                  <Input value={search.buyer} onChange={(e) => update({ buyer: e.target.value })} />
                </label>
                <label>
                  Location
                  <Input value={search.location} onChange={(e) => update({ location: e.target.value })} />
                </label>
                {(["keywords", "exclude"] as const).map((k) => (
                  <label key={k}>
                    {k === "keywords" ? "Keywords" : "Exclude"}
                    <Input
                      value={search[k].join(",")}
                      onChange={(e) => update({ [k]: e.target.value.split(",") })}
                    />
                  </label>
                ))}
                <label>
                  Draft campaign
                  <select
                    className={selectClass}
                    value={search.campaignId ?? ""}
                    onChange={(e) => update({ campaignId: e.target.value || undefined })}
                  >
                    <option value="">No campaign</option>
                    {data.campaigns.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </label>
                {(["from", "to"] as const).map((k) => (
                  <label key={k}>
                    Published {titleCase(k)}
                    <Input
                      type="date"
                      value={search[k] ?? ""}
                      onChange={(e) => update({ [k]: e.target.value || undefined })}
                    />
                  </label>
                ))}
                <label>
                  Minimum score
                  <Input
                    type="number"
                    min={0}
                    max={100}
                    value={search.minimum}
                    onChange={(e) => update({ minimum: Number(e.target.value) })}
                  />
                </label>
                <label>
                  Shortlist size
                  <Input
                    type="number"
                    min={1}
                    max={20}
                    value={search.limit}
                    onChange={(e) => update({ limit: Number(e.target.value) })}
                  />
                </label>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" onClick={() => submit("preview", { search })}>
                  Preview queries
                </Button>
                <Button onClick={() => submit("search", { search })}>Search reviewed sources</Button>
              </div>
              {queries.map((q) => (
                <p key={q}>{q}</p>
              ))}
              <div className="flex flex-wrap gap-2">
                <Input
                  className="max-w-xs"
                  placeholder="Saved search name"
                  value={planName}
                  onChange={(e) => setPlanName(e.target.value)}
                />
                <Button
                  variant="outline"
                  disabled={!planName.trim()}
                  onClick={() => submit("save", { name: planName, search })}
                >
                  Save search
                </Button>
                {data.plans.map((p) => (
                  <Button
                    key={p.id}
                    variant="outline"
                    onClick={() => {
                      setSearch(p.search);
                      setQueries([]);
                    }}
                  >
                    {p.name}
                  </Button>
                ))}
              </div>
            </>
          )}
          {tab === "Results" && (
            <>
              <p>
                Last {runs.length} evidence searches · {runs.reduce((n, r) => n + r.foundCount, 0)} records
                checked · {runs.reduce((n, r) => n + r.createdCount, 0)} leads accepted. Scores measure fit.
                They are not purchase probabilities.
              </p>
              {Object.entries(data.feedback).map(([kind, r]) => (
                <p key={kind}>
                  {kind} · {r.relevant} relevant · {r.irrelevant} irrelevant.
                  {r.irrelevant > r.relevant && allowed.length>1 && allowed.includes(kind as SourceKind) && <Button variant="outline" size="sm" onClick={()=>{
                    update({sources:allowed.filter(k=>k!==kind)});setTab("Search");
                  }}>Review search without {kind}</Button>}
                  {r.relevant > r.irrelevant && allowed.includes(kind as SourceKind) && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        update({ sources: [kind as SourceKind] });
                        setTab("Search");
                      }}
                    >
                      Review a focused search
                    </Button>
                  )}
                </p>
              ))}
              {runs.map((run) => (
                <details key={run.id} className="rounded-md border p-3" open={run === runs[0]}>
                  <summary>
                    {run.criteria.diagnostics.mode} · {run.status.replace(/_/g, " ")} · {run.results.length}{" "}
                    shortlisted · {run.createdCount} accepted
                  </summary>
                  {run.error && <p>{run.error}</p>}
                  <pre className="whitespace-pre-wrap text-xs text-muted-foreground">
                    {JSON.stringify(run.criteria.diagnostics, null, 2)}
                  </pre>
                  {!!run.criteria.diagnostics.duplicates?.length && (
                    <p className="text-xs text-amber-700">
                      Duplicates skipped: {run.criteria.diagnostics.duplicates.length} ·{" "}
                      {run.criteria.diagnostics.duplicates
                        .slice(0, 3)
                        .map((duplicate) => `${duplicate.company} (${duplicate.reason})`)
                        .join("; ")}
                    </p>
                  )}
                  {run.results.map((r) => (
                    <div key={r.id} className="mt-4 space-y-2 border-t pt-3">
                      <strong>
                        {r.company} · {r.score}/100 · {r.classification.replace(/_/g, " ")}
                      </strong>
                      <p className="text-xs font-medium">
                        {r.classification.startsWith("explicit")
                          ? "Verified buyer requirement (source-grounded, human-approved)"
                          : r.classification === "withdrawn"
                            ? "Withdrawn requirement - do not pursue"
                            : r.classification === "expired"
                              ? "Expired requirement - do not pursue"
                              : "Potential prospect only - no confirmed buyer requirement"}
                      </p>
                      <p>
                        {r.title} · {r.evidence}
                      </p>
                      {!!r.reasons?.length && (
                        <ul className="list-disc space-y-0.5 pl-5 text-xs text-muted-foreground">
                          {r.reasons.map((reason) => (
                            <li key={reason}>{reason}</li>
                          ))}
                        </ul>
                      )}
                      {!!r.missing?.length && (
                        <p className="text-xs text-amber-700">Missing information: {r.missing.join(", ")}</p>
                      )}
                      <a href={r.url} className="underline" rel="noopener noreferrer" target="_blank">
                        {r.existingLead?"Open existing CRM enquiry":"Check original source"}
                      </a>
                      <p>
                        {r.rankings[0].product} · {r.rankings[0].matches.join(", ")} · deadline{" "}
                        {r.deadline ?? "unknown"}
                      </p>
                      <p>
                        {Object.entries(r.breakdown)
                          .map(([k, v]) => k + " +" + v)
                          .join(" · ")}
                      </p>
                      <p>Human review required. No permission to contact is assumed.</p>
                      <div className="flex flex-wrap gap-2">
                        {data.owner && !r.existingLead && (
                          <Button
                            onClick={async () => {
                              if (
                                await appConfirm(
                                  "Add this organization to CRM for manual review without sending a message?",
                                )
                              )
                                submit("accept", { runId: run.id, evidenceId: r.id, confirm: true });
                            }}
                          >
                            Accept into CRM
                          </Button>
                        )}
                        {["relevant", "irrelevant"].map((rating) => (
                          <Button
                            key={rating}
                            variant="outline"
                            onClick={() => submit("feedback", { runId: run.id, evidenceId: r.id, rating })}
                          >
                            {rating}
                          </Button>
                        ))}
                      </div>
                    </div>
                  ))}
                </details>
              ))}
            </>
          )}
        </fieldset>
      </CardContent>
    </Card>
  );
}

const FIELD_LABELS: Record<string, string> = {
  sourceType: "Source type",
  organization: "Organization",
  buyerIndustry: "Buyer industry",
  title: "Requirement title",
  url: "Original source URL",
  location: "Location",
  published: "Published date",
  deadline: "Closing date",
  budget: "Published budget",
  currency: "Currency",
  quantity: "Quantity",
  eligibility: "Eligibility",
  channel: "Permitted channel",
  integrationRequirements: "Integration requirements",
  summary: "Evidence summary",
  explicitDemand: "Explicit buying intent",
  withdrawn: "Cancelled or withdrawn",
};

const FIELD_ORDER = Object.keys(FIELD_LABELS);

function displayValue(key: string, value: string | null): string {
  if (!value) return "";
  if (key === "explicitDemand" || key === "withdrawn") return value === "true" ? "Yes" : "No";
  return value;
}

function formElement(form: HTMLFormElement, name: string) {
  return form.elements.namedItem(name) as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | null;
}

function fillElement(
  element: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | null,
  value: string,
  replace: boolean
) {
  if (!element || !value) return false;
  if (element instanceof HTMLInputElement && element.type === "checkbox") {
    element.checked = value === "true";
    element.dataset.autofilled = "true";
    return true;
  }
  if (!replace && element.value && element.dataset.autofilled !== "true") return false;
  element.value = value;
  element.dataset.autofilled = "true";
  element.dispatchEvent(new Event("input", { bubbles: true }));
  element.dispatchEvent(new Event("change", { bubbles: true }));
  return true;
}

/**
 * Intelligent Evidence Auto-Fill: paste, document upload or authorized URL
 * retrieval -> extraction with source excerpts -> review -> apply to the
 * existing Evidence form. Manual values are preserved unless explicitly
 * replaced; conflicts require a manual choice; authorization and approval
 * remain manual.
 */
function EvidenceAutoFill() {
  const [mode, setMode] = useState<"paste" | "document" | "url" | "feed">("paste");
  const [text, setText] = useState("");
  const [sourceUrl, setSourceUrl] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [docAuthorized, setDocAuthorized] = useState(false);
  const [urlAuthorized, setUrlAuthorized] = useState(false);
  const [feedUrl, setFeedUrl] = useState("");
  const [feedAuthorized, setFeedAuthorized] = useState(false);
  const [feedBusy, setFeedBusy] = useState(false);
  const [feedError, setFeedError] = useState<string | null>(null);
  const [feed, setFeed] = useState<FeedResult | null>(null);
  const [useLocalAi, setUseLocalAi] = useState(false);
  const [replace, setReplace] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ExtractionResult | null>(null);
  const [resolutions, setResolutions] = useState<Record<string, string>>({});
  const stampRef = useRef("");

  const stamp = () => {
    if (mode === "document") {
      return ["document", file?.name ?? "", file?.size ?? 0, docAuthorized, useLocalAi].join("|");
    }
    if (mode === "url") return ["url", sourceUrl, urlAuthorized, useLocalAi].join("|");
    return ["paste", text, sourceUrl, useLocalAi].join("|");
  };
  const invalidate = () => {
    stampRef.current = "";
    setResult(null);
    setResolutions({});
    setError(null);
  };
  const switchMode = (next: "paste" | "document" | "url" | "feed") => {
    setMode(next);
    setFeedError(null);
    invalidate();
  };

  const finish = (json: ExtractionResult, requestStamp: string) => {
    if (stampRef.current !== requestStamp) {
      toast.info("Input changed during extraction - extract again to refresh the result.");
      return;
    }
    setResult({ ...json, _stamp: requestStamp });
  };

  const extractPasteValues = async (requestText: string, requestSourceUrl: string) => {
    if (busy) return;
    const requestStamp = ["paste", requestText, requestSourceUrl, useLocalAi].join("|");
    stampRef.current = requestStamp;
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const res = await fetch("/api/v1/research/evidence/extract", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: requestText,
          ...(requestSourceUrl.trim() ? { sourceUrl: requestSourceUrl.trim() } : {}),
          useLocalAi,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.error?.message || "Extraction failed");
      finish(json, requestStamp);
    } catch (err: any) {
      setError(err?.message || "Extraction failed");
    } finally {
      setBusy(false);
    }
  };

  const extractPaste = () => extractPasteValues(text, sourceUrl);

  const extractDocument = async () => {
    if (busy) return;
    if (!file) return setError("Choose a PDF, DOCX or TXT file.");
    if (file.size > 5 * 1024 * 1024) return setError("Documents must be 5 MB or smaller.");
    if (!docAuthorized) return setError("Confirm you are authorized to process this document.");
    const requestStamp = stamp();
    stampRef.current = requestStamp;
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const body = new FormData();
      body.append("file", file);
      body.append("confirm", "true");
      body.append("useLocalAi", String(useLocalAi));
      const res = await fetch("/api/v1/research/evidence/document", { method: "POST", body });
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.error?.message || "Document extraction failed");
      finish(json, requestStamp);
    } catch (err: any) {
      setError(err?.message || "Document extraction failed");
    } finally {
      setBusy(false);
    }
  };

  const extractUrl = async () => {
    if (busy) return;
    if (!sourceUrl.trim()) return setError("Enter an HTTPS source URL.");
    if (!urlAuthorized) return setError("Confirm you are authorized to retrieve this URL.");
    const requestStamp = stamp();
    stampRef.current = requestStamp;
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const res = await fetch("/api/v1/research/evidence/url", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: sourceUrl.trim(), authorized: true, useLocalAi }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.error?.message || "URL import failed");
      finish(json, requestStamp);
    } catch (err: any) {
      setError(err?.message || "URL import failed");
    } finally {
      setBusy(false);
    }
  };

  const loadFeed = async () => {
    if (feedBusy) return;
    if (!feedUrl.trim()) return setFeedError("Enter an HTTPS feed URL.");
    if (!feedAuthorized) return setFeedError("Confirm you are authorized to retrieve this feed.");
    setFeedBusy(true);
    setFeedError(null);
    setFeed(null);
    try {
      const res = await fetch("/api/v1/research/evidence/feed", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: feedUrl.trim(), authorized: true }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.error?.message || "The feed could not be read");
      setFeed(json as FeedResult);
    } catch (err: any) {
      setFeedError(err?.message || "The feed could not be read");
    } finally {
      setFeedBusy(false);
    }
  };

  const selectFeedEntry = (entry: FeedEntry) => {
    const combined = `${entry.title}\n\n${entry.summary}`.trim();
    setMode("paste");
    setText(combined);
    setSourceUrl(entry.url);
    setError(null);
    setResolutions({});
    setResult(null);
    void extractPasteValues(combined, entry.url);
  };

  const runExtract = () => {
    if (mode === "feed") return loadFeed();
    if (mode === "paste") return extractPaste();
    if (mode === "document") return extractDocument();
    return extractUrl();
  };

  const apply = () => {
    const form = document.getElementById("evidence-form") as HTMLFormElement | null;
    if (!form || !result?.data) return;
    if (stampRef.current && result._stamp && stampRef.current !== result._stamp) {
      toast.error("The input changed after extraction. Run Extract and Auto-Fill again.");
      return;
    }
    const data = result.data;
    const conflictFields = FIELD_ORDER.filter((key) => data[key]?.kind === "conflict");
    const unresolved = conflictFields.filter((key) => !resolutions[key]);
    const chosen = (key: string): ExtractedField | undefined => {
      const field = data[key];
      if (!field) return undefined;
      if (field.kind === "conflict") {
        const selected = resolutions[key];
        if (!selected) return undefined;
        const alternative = field.alternatives?.find((item) => item.value === selected);
        return { value: selected, kind: "verified_source", excerpt: alternative?.excerpt ?? null };
      }
      return field;
    };

    const mapping: Array<[string, string]> = [
      ["organization", "company"],
      ["buyerIndustry", "industry"],
      ["location", "location"],
      ["url", "url"],
      ["title", "title"],
      ["published", "published"],
      ["deadline", "deadline"],
      ["budget", "budget"],
      ["quantity", "quantity"],
      ["eligibility", "eligibility"],
      ["channel", "contactChannel"],
      ["summary", "evidence"],
    ];
    for (const [key, name] of mapping) {
      const field = chosen(key);
      if (field?.value) fillElement(formElement(form, name), field.value, replace);
    }

    const kindField = chosen("sourceType");
    if (kindField?.value) {
      const select = formElement(form, "kind") as HTMLSelectElement | null;
      if (select) {
        const manual = select.dataset.manual === "true" && select.dataset.autofilled !== "true";
        if (replace || !manual) {
          const target = kindField.value.toLowerCase();
          const option = Array.from(select.options).find(
            (item) => item.value.toLowerCase() === target || item.textContent?.trim().toLowerCase() === target
          );
          if (option) {
            select.value = option.value;
            select.dataset.autofilled = "true";
          }
        }
      }
    }

    const integration = chosen("integrationRequirements");
    if (integration?.value) {
      const templateInputs = Array.from(
        form.querySelectorAll('input[name^="field-"]')
      ) as HTMLInputElement[];
      const target = templateInputs.find((input) =>
        /integration/i.test(input.closest("label")?.textContent ?? "")
      );
      if (target) fillElement(target, integration.value, replace);
    }

    // Source-linked checkboxes always reflect the newly applied evidence so
    // switching requirements can never retain a stale intent/withdrawal flag.
    const explicit = chosen("explicitDemand");
    const explicitBox = formElement(form, "explicit") as HTMLInputElement | null;
    if (explicitBox) {
      explicitBox.checked = explicit?.value === "true";
      explicitBox.dataset.autofilled = "true";
    }
    const withdrawn = chosen("withdrawn");
    const withdrawnBox = formElement(form, "withdrawn") as HTMLInputElement | null;
    if (withdrawnBox) {
      withdrawnBox.checked = withdrawn?.value === "true";
      withdrawnBox.dataset.autofilled = "true";
    }

    toast.success(
      unresolved.length
        ? `Auto-filled. Resolve these conflicts manually: ${unresolved.map((key) => FIELD_LABELS[key]).join(", ")}`
        : "Auto-filled fields - review every value before adding evidence"
    );
  };

  const data = result?.data ?? {};
  const missing = FIELD_ORDER.filter((key) => !data[key] || data[key]?.kind === "missing");
  const shown = FIELD_ORDER.filter((key) => data[key] && data[key]?.kind !== "missing");

  return (
    <section className="space-y-3 rounded-lg border border-border p-4" aria-label="Intelligent Evidence Auto-Fill">
      <div>
        <h3 className="text-base font-semibold">Intelligent Evidence Auto-Fill</h3>
        <p className="text-xs text-muted-foreground">
          Import a requirement from pasted text, a PDF/DOCX/TXT document or an authorized public HTTPS
          page. Extracted facts keep their source excerpt; missing fields stay empty and nothing is
          certified or approved automatically.
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        {(
          [
            ["paste", "Paste text"],
            ["document", "Upload document"],
            ["url", "Authorized URL"],
            ["feed", "Requirement feed"],
          ] as const
        ).map(([value, label]) => (
          <Button
            key={value}
            type="button"
            size="sm"
            variant={mode === value ? "default" : "outline"}
            onClick={() => switchMode(value)}
          >
            {label}
          </Button>
        ))}
      </div>

      {mode === "paste" && (
        <>
          <div className="space-y-1">
            <label htmlFor="auto-text" className="block text-sm font-medium">Requirement text</label>
            <textarea
              id="auto-text"
              rows={5}
              maxLength={50000}
              className="block w-full rounded-md border bg-background p-3 text-sm"
              placeholder="Paste the requirement / RFP / tender text (20 to 50,000 characters)"
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                invalidate();
              }}
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="auto-url" className="block text-sm font-medium">
              Original source URL (optional, HTTPS)
            </label>
            <Input
              id="auto-url"
              type="url"
              placeholder="https://example.com/rfp"
              value={sourceUrl}
              onChange={(e) => {
                setSourceUrl(e.target.value);
                invalidate();
              }}
            />
          </div>
        </>
      )}

      {mode === "document" && (
        <div className="space-y-2">
          <label htmlFor="auto-file" className="block text-sm font-medium">PDF, DOCX or TXT (max 5 MB)</label>
          <Input
            id="auto-file"
            type="file"
            accept=".pdf,.docx,.txt,application/pdf,text/plain"
            onChange={(e) => {
              setFile(e.target.files?.[0] ?? null);
              invalidate();
            }}
          />
          <label className="flex items-center gap-2 text-xs">
            <input
              type="checkbox"
              checked={docAuthorized}
              onChange={(e) => {
                setDocAuthorized(e.target.checked);
                invalidate();
              }}
            />{" "}
            I am authorized to process this document for evidence review.
          </label>
          <p className="text-[11px] text-muted-foreground">
            Text is extracted locally; scanned or image-only PDFs are reported instead of guessed.
          </p>
        </div>
      )}

      {mode === "url" && (
        <div className="space-y-2">
          <div className="space-y-1">
            <label htmlFor="auto-fetch-url" className="block text-sm font-medium">Public HTTPS requirement URL</label>
            <Input
              id="auto-fetch-url"
              type="url"
              placeholder="https://buyer.example/rfp"
              value={sourceUrl}
              onChange={(e) => {
                setSourceUrl(e.target.value);
                invalidate();
              }}
            />
          </div>
          <label className="flex items-center gap-2 text-xs">
            <input
              type="checkbox"
              checked={urlAuthorized}
              onChange={(e) => {
                setUrlAuthorized(e.target.checked);
                invalidate();
              }}
            />{" "}
            I am authorized to retrieve this public page for evidence review. No login, CAPTCHA or
            paywall is bypassed.
          </label>
          <p className="text-[11px] text-muted-foreground">
            HTTPS only · private/local/IP hosts blocked · redirects re-validated · 2 MB and 12 s limits.
          </p>
        </div>
      )}

      {mode === "feed" && (
        <div className="space-y-2">
          <div className="space-y-1">
            <label htmlFor="auto-feed-url" className="block text-sm font-medium">
              Authorized RSS, Atom or JSON requirement feed
            </label>
            <Input
              id="auto-feed-url"
              type="url"
              placeholder="https://buyer.example/requirements.xml"
              value={feedUrl}
              onChange={(e) => {
                setFeedUrl(e.target.value);
                setFeed(null);
                setFeedError(null);
              }}
            />
          </div>
          <label className="flex items-center gap-2 text-xs">
            <input
              type="checkbox"
              checked={feedAuthorized}
              onChange={(e) => {
                setFeedAuthorized(e.target.checked);
                setFeed(null);
                setFeedError(null);
              }}
            />{" "}
            I am authorized to retrieve this feed and its entries for evidence review. No login,
            CAPTCHA or paywall is bypassed.
          </label>
          <p className="text-[11px] text-muted-foreground">
            HTTPS only · private/local/IP hosts blocked · redirects re-validated · 2 MB and 12 s
            limits. Feed items are untrusted: opening an entry only fills the review text, and
            nothing is saved or approved automatically.
          </p>
          <Button
            id="auto-feed-load"
            type="button"
            size="sm"
            variant="outline"
            onClick={loadFeed}
            disabled={feedBusy || !feedUrl.trim() || !feedAuthorized}
          >
            {feedBusy ? "Loading feed…" : "Load feed entries"}
          </Button>
          {feedError && (
            <p role="alert" className="text-xs text-destructive">
              {feedError}
            </p>
          )}
          {feed && (
            <div className="space-y-2 rounded-md border border-border p-3 text-xs" data-testid="feed-entries">
              <p className="font-medium">
                {feed.feed.format.toUpperCase()} feed · {feed.entries.length} requirement entries
                {feed.feed.skipped ? ` · ${feed.feed.skipped} skipped` : ""}
              </p>
              <p className="break-all text-muted-foreground">{feed.feed.finalUrl}</p>
              {!!feed.warnings.length && (
                <ul className="list-disc space-y-0.5 pl-4 text-amber-700">
                  {feed.warnings.map((warning) => (
                    <li key={warning}>{warning}</li>
                  ))}
                </ul>
              )}
              <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
                {feed.entries.map((entry) => (
                  <div key={entry.id} className="space-y-1 rounded border border-border/70 p-2">
                    <p className="font-medium">{entry.title}</p>
                    <p className="text-muted-foreground">
                      {entry.published ?? "date unknown"} · {entry.url}
                    </p>
                    <p>{entry.summary.slice(0, 300)}</p>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      data-feed-entry={entry.url}
                      onClick={() => selectFeedEntry(entry)}
                    >
                      Use this requirement
                    </Button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-4 text-xs">
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={useLocalAi}
            onChange={(e) => {
              setUseLocalAi(e.target.checked);
              invalidate();
            }}
          />{" "}
          Use local Ollama for unstructured text (falls back to deterministic parsing)
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} />{" "}
          Replace values I already entered
        </label>
      </div>

      <div className="flex flex-wrap gap-2">
        {mode !== "feed" && (
          <Button
            id="auto-extract"
            type="button"
            size="sm"
            onClick={runExtract}
            disabled={
              busy ||
              (mode === "paste" && text.trim().length < 20) ||
              (mode === "document" && (!file || !docAuthorized)) ||
              (mode === "url" && (!sourceUrl.trim() || !urlAuthorized))
            }
          >
            {busy
              ? mode === "document"
                ? "Reading document…"
                : mode === "url"
                  ? "Retrieving URL…"
                  : "Extracting…"
              : mode === "paste"
                ? "Extract and Auto-Fill"
                : mode === "document"
                  ? "Extract from document"
                  : "Retrieve URL and extract"}
          </Button>
        )}
        {result && (
          <Button id="auto-apply" type="button" size="sm" variant="outline" onClick={apply}>
            Apply to Evidence form
          </Button>
        )}
      </div>

      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}{" "}
          <Button type="button" size="sm" variant="ghost" onClick={runExtract}>
            Retry
          </Button>
        </p>
      )}

      {result && (
        <div className="space-y-2 rounded-md border border-border p-3 text-xs" data-testid="auto-result">
          <p className="font-medium">
            Extraction engine:{" "}
            {result.engine === "local_ai"
              ? `Local Ollama (${result.modelKey ?? "local model"}) + deterministic validation`
              : "Deterministic parser"}
          </p>
          {result.aiNotice && <p className="text-amber-700">{result.aiNotice}</p>}
          {result.document && (
            <p className="text-muted-foreground">
              Document: {result.document.name} ({result.document.format.toUpperCase()},{" "}
              {result.document.characters} characters extracted)
            </p>
          )}
          {result.source && (
            <p className="text-muted-foreground">
              Source: {result.source.finalUrl} ({result.source.contentType}, {result.source.characters}{" "}
              characters)
            </p>
          )}
          {!!result.warnings?.length && (
            <ul className="list-disc space-y-0.5 pl-4 text-amber-700">
              {result.warnings.map((warning) => (
                <li key={warning}>{warning}</li>
              ))}
            </ul>
          )}
          <p>
            <span className="font-medium">Auto-filled ({result.autoFilled?.length ?? 0}):</span>{" "}
            {(result.autoFilled ?? []).map((key) => FIELD_LABELS[key] ?? key).join(", ") || "none"}
          </p>
          <p>
            <span className="font-medium">Needs review:</span>{" "}
            {(result.needsReview ?? []).map((key) => FIELD_LABELS[key] ?? key).join(", ") || "none"}
          </p>
          <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
            {shown.map((key) => {
              const field = data[key]!;
              const isConflict = field.kind === "conflict";
              return (
                <div key={key} className="rounded border border-border/70 p-2" data-field={key}>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-medium">{FIELD_LABELS[key]}:</span>
                    {!isConflict && (
                      <span data-value={field.value ?? ""}>{displayValue(key, field.value)}</span>
                    )}
                    {field.kind !== "verified_source" && (
                      <span className="rounded bg-amber-100 px-1 text-[10px] text-amber-800">
                        {field.kind === "conflict" ? "conflict - manual review" : field.kind}
                      </span>
                    )}
                  </div>
                  {isConflict && (
                    <div className="mt-1 space-y-1">
                      <select
                        aria-label={`Resolve ${FIELD_LABELS[key]}`}
                        className="block h-8 w-full rounded-md border bg-background px-2 text-xs"
                        value={resolutions[key] ?? ""}
                        onChange={(e) =>
                          setResolutions({ ...resolutions, [key]: e.target.value })
                        }
                      >
                        <option value="">Choose manually (not applied)</option>
                        {(field.alternatives ?? []).map((alternative) => (
                          <option key={alternative.value} value={alternative.value}>
                            {displayValue(key, alternative.value)} — &quot;
                            {alternative.excerpt.slice(0, 80)}&quot;
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                  {field.excerpt && (
                    <p className="mt-1 text-muted-foreground">Source excerpt: &quot;{field.excerpt}&quot;</p>
                  )}
                </div>
              );
            })}
          </div>
          {!!missing.length && (
            <p className="text-muted-foreground">
              Not found (left empty): {missing.map((key) => FIELD_LABELS[key]).join(", ")}
            </p>
          )}
          <p className="text-muted-foreground">
            {result.note ??
              "Source-grounded extraction, not independently verified facts. Confirm the source authorization checkbox yourself."}
          </p>
        </div>
      )}

      <IcpEvidencePicker />
    </section>
  );
}

/** Approved standalone ICP selector for the Evidence form (preview before apply). */
function IcpEvidencePicker() {
  const [icps, setIcps] = useState<IcpProfile[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/v1/icps", { cache: "no-store" })
      .then(async (res) => {
        const json = await res.json().catch(() => null);
        if (!res.ok) throw new Error(json?.error?.message || "Could not load ICP profiles.");
        const rows = Array.isArray(json?.data) ? json.data : [];
        setIcps(rows.filter((icp: IcpProfile) => icp.status === "approved"));
      })
      .catch((err) => setLoadError(err?.message || "Could not load ICP profiles."));
  }, []);

  const icp = icps.find((item) => item.id === selectedId);
  const apply = () => {
    const form = document.getElementById("evidence-form") as HTMLFormElement | null;
    if (!form || !icp) return;
    const industry = icp.targetIndustries?.[0] ? formatIndustry(icp.targetIndustries[0]) : "";
    const location = (icp.locations ?? []).map(locationText).filter(Boolean)[0] ?? "";
    const filled: string[] = [];
    if (industry && fillElement(formElement(form, "industry") as HTMLInputElement | null, industry, false)) {
      filled.push("Buyer industry");
    }
    if (location && fillElement(formElement(form, "location") as HTMLInputElement | null, location, false)) {
      filled.push("Location");
    }
    const problems = (icp.problems ?? []).join(", ");
    if (problems) {
      const templateInputs = Array.from(
        form.querySelectorAll('input[name^="field-"]')
      ) as HTMLInputElement[];
      const problemInput = templateInputs.find((input) =>
        /problem|customer/i.test(input.closest("label")?.textContent ?? "")
      );
      if (problemInput && fillElement(problemInput, problems, false)) filled.push("Customer problems");
    }
    toast.success(
      filled.length
        ? `Applied ${filled.join(", ")} from ${icp.name} v${icp.version}. Review before adding evidence.`
        : "No empty applicable fields were filled. Clear or edit a field to apply ICP details."
    );
  };

  return (
    <div className="space-y-2 rounded-md border border-dashed border-border p-3 text-xs" data-testid="icp-evidence-picker">
      <p className="text-sm font-medium">Approved ICP configuration</p>
      <p className="text-muted-foreground">
        Select an approved ICP for this workspace to preview its buyer criteria. Applying fills only
        empty Evidence fields; the approved ICP record and version are not changed.
      </p>
      {loadError && <p className="text-destructive">{loadError}</p>}
      {!loadError && icps.length === 0 && (
        <p className="text-muted-foreground">No approved ICP profiles are available in this workspace.</p>
      )}
      {icps.length > 0 && (
        <>
          <label htmlFor="icp-evidence-select" className="block text-xs font-medium">
            Approved ICP
          </label>
          <select
            id="icp-evidence-select"
            className="block h-9 w-full rounded-md border bg-background px-2 text-xs"
            value={selectedId}
            onChange={(e) => setSelectedId(e.target.value)}
          >
            <option value="">Select approved ICP</option>
            {icps.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name} v{item.version}
              </option>
            ))}
          </select>
        </>
      )}
      {icp && (
        <div className="space-y-1 rounded border border-border p-2" data-testid="icp-evidence-preview">
          <p className="font-medium">
            Preview · {icp.name} v{icp.version}
          </p>
          <p>Products and services: {(icp.products ?? []).join(", ") || "None"}</p>
          <p>Target buyer industries: {(icp.targetIndustries ?? []).map(formatIndustry).join(", ") || "None"}</p>
          <p>Target locations: {(icp.locations ?? []).map(locationText).filter(Boolean).join("; ") || "None"}</p>
          <p>Customer problems: {(icp.problems ?? []).join(", ") || "None"}</p>
          <p>Positive keywords: {(icp.positiveKeywords ?? []).join(", ") || "None"}</p>
          <p>Negative keywords: {(icp.negativeKeywords ?? []).join(", ") || "None"}</p>
          <p>Buying intent signals: {(icp.intentSignals ?? []).join(", ") || "None"}</p>
          <p>Qualification threshold: {icp.scoreThreshold ?? 0}/100</p>
          <Button id="icp-evidence-apply" type="button" size="sm" variant="outline" onClick={apply}>
            Apply preview to empty Evidence fields
          </Button>
        </div>
      )}
    </div>
  );
}
