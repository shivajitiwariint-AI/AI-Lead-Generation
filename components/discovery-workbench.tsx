"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { appConfirm } from "@/components/app-dialogs";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { csvHeaders } from "@/lib/ai/discovery-import";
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
  }>;
  criteria: {
    diagnostics: { mode: string; qualified: number; rejected: Record<string, number>; checkedAt: string };
  };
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
  const [approvedIcps, setApprovedIcps] = useState<Array<{ id: string; name: string; status: string }>>([]);
  const [search, setSearch] = useState<Search>(blank);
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
                          {t.name} · v{t.version}
                        </option>
                      ))}
                  </select>
                </label>
                <label className="block">
                  Discovery objective
                  <Input name="objective" defaultValue={initial?.objective ?? template?.objective} />
                </label>
                <Products items={data.offers} selected={products} onChange={setProducts} />
                {products.map((p, i) => {
                  const icp = initial?.icps?.find((x) => x.product === p);
                  return (
                    <details key={p}>
                      <summary>{p} · optional ideal customer profile</summary>
                      <Input
                        name={"buyers-" + i}
                        defaultValue={icp?.buyers.join(", ")}
                        placeholder="Buyer industries, comma separated"
                      />
                      <Input
                        name={"terms-" + i}
                        defaultValue={icp?.keywords.join(", ")}
                        placeholder="Additional buying signals"
                      />
                      <Input
                        name={"avoid-" + i}
                        defaultValue={icp?.exclude.join(", ")}
                        placeholder="Disqualifying terms"
                      />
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
                      {k}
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
                  <Input name="notes" defaultValue={initial?.notes} />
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
          {tab === "Evidence" &&
            profile &&
            (data.owner ? (
              <form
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
                    <select name="kind" className={selectClass}>
                      {allowed
                        .filter((k) => k !== "csv")
                        .map((k) => (
                          <option key={k}>{k}</option>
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
                      <option key={k}>{k}</option>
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
                      <option key={m}>{m}</option>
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
                    Published {k}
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
                  {run.results.map((r) => (
                    <div key={r.id} className="mt-4 space-y-2 border-t pt-3">
                      <strong>
                        {r.company} · {r.score}/100 · {r.classification.replace(/_/g, " ")}
                      </strong>
                      <p>
                        {r.title} · {r.evidence}
                      </p>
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
