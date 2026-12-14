import { safeProviderError } from "@/lib/ai/discovery-outcome";
import { resolveDataSource } from "@/lib/data-sources";
import { meteredDataSourceCall } from "@/lib/data-source-usage";

/**
 * Real-data discovery adapters. Only official APIs are used — no scraping of
 * Google, LinkedIn, Justdial, IndiaMART or TradeIndia. Every candidate keeps
 * its source URL and is marked unverified until a human checks it.
 */

export interface DiscoveredCandidate {
  name: string;
  title?: string | null;
  company: string;
  email?: string | null;
  phone?: string | null;
  website?: string | null;
  industry?: string | null;
  location?: string | null;
  reason: string;
  sourcePlatform: string;
  sourceUrl?: string | null;
  externalId?: string | null;
  websiteSignals?: string[];
  websiteAnalysis?: string;
  performanceScore?: number | null;
  linkedin?: string | null;
  verified: boolean;
  confidence?: number | null;
  /** Explicitly carried by the source payload only; never inferred. */
  publishedAt?: string | null;
  deadline?: string | null;
  budget?: string | null;
  propertyInterest?: string | null;
}

export interface DiscoverOptions {
  allowedProviders: string[];
  tenantId?: string | null;
  query: string;
  location?: string | null;
  industry?: string | null;
  maxResults: number;
}

export interface DiscoverResult {
  completed: string[];
  candidates: DiscoveredCandidate[];
  sources: string[];
  errors: string[];
  usedLive: boolean;
}

function normalizeWebsite(value?: string | null): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
}

function domainOf(value?: string | null): string | null {
  const url = normalizeWebsite(value);
  if (!url) return null;
  try {
    return new URL(url).hostname.replace(/^www\./i, "").toLowerCase();
  } catch {
    return null;
  }
}

async function fetchJson(url: string, init?: RequestInit, timeoutMs = 12000): Promise<any> {
  const res = await fetch(url, {
    ...init,
    redirect:"error",
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  const data=await res.json();
  if (!data || typeof data!=="object" || data.error || data.errors?.length) throw new Error("Invalid provider response");
  return data;
}

function splitName(value: string): { first: string; last: string } {
  const parts = value.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { first: "", last: "" };
  if (parts.length === 1) return { first: parts[0], last: "" };
  return { first: parts[0], last: parts.slice(1).join(" ") };
}

/* ---------------------------- Discovery ---------------------------- */

async function searchGooglePlaces(
  apiKey: string,
  opts: DiscoverOptions
): Promise<DiscoveredCandidate[]> {
  const textQuery = [opts.query, opts.location].filter(Boolean).join(" in ");
  const data = await fetchJson(
    "https://places.googleapis.com/v1/places:searchText",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": apiKey,
        "X-Goog-FieldMask": [
          "places.id",
          "places.displayName",
          "places.formattedAddress",
          "places.websiteUri",
          "places.internationalPhoneNumber",
          "places.rating",
          "places.userRatingCount",
          "places.googleMapsUri",
        ].join(","),
      },
      body: JSON.stringify({
        textQuery,
        pageSize: Math.min(Math.max(opts.maxResults, 1), 20),
      }),
    }
  );

  const places: any[] = Array.isArray(data?.places) ? data.places : [];
  return places.map((place) => {
    const name = String(place?.displayName?.text ?? "").trim();
    const rating = typeof place?.rating === "number" ? ` · ${place.rating.toFixed(1)}★` : "";
    const reviews =
      typeof place?.userRatingCount === "number"
        ? ` (${place.userRatingCount} reviews)`
        : "";
    return {
      name,
      company: name,
      phone: place?.internationalPhoneNumber ? String(place.internationalPhoneNumber) : null,
      website: place?.websiteUri ? String(place.websiteUri) : null,
      location: place?.formattedAddress ? String(place.formattedAddress) : null,
      industry: opts.industry ?? null,
      reason: `Real local business found on Google Maps${rating}${reviews}. No contact email available yet.`,
      sourcePlatform: "Google Maps",
      sourceUrl: place?.googleMapsUri ? String(place.googleMapsUri) : null,
      externalId: place?.id ? String(place.id) : null,
      email: null,
      title: null,
      verified: false,
      confidence: 0.9,
    };
  });
}

/* --------------------------- Enrichment ----------------------------- */

async function enrichWithApollo(
  candidate: DiscoveredCandidate,
  apiKey: string
): Promise<DiscoveredCandidate> {
  if (!candidate.website) return candidate;
  const domain = domainOf(candidate.website);
  if (!domain) return candidate;
  const { first, last } = splitName(candidate.name);
  {
    const data = await fetchJson(
      "https://api.apollo.io/api/v1/people/match",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Api-Key": apiKey,
        },
        body: JSON.stringify({ first_name: first, last_name: last, domain }),
      }
    );
    const person = data?.person ?? data;
    if (!person) return candidate;
    const phone = Array.isArray(person.phone_numbers)
      ? person.phone_numbers.find((p: any) => p?.sanitized_number || p?.raw_number)
      : null;
    return {
      ...candidate,
      email: candidate.email || person.email || null,
      title: candidate.title || person.title || null,
      linkedin: candidate.linkedin || person.linkedin_url || null,
      phone: candidate.phone || phone?.sanitized_number || phone?.raw_number || null,
    };
  }
}

async function enrichWithHunter(
  candidate: DiscoveredCandidate,
  apiKey: string
): Promise<DiscoveredCandidate> {
  if (!candidate.website) return candidate;
  const domain = domainOf(candidate.website);
  if (!domain) return candidate;
  const { first, last } = splitName(candidate.name);
  {
    const params = new URLSearchParams({ domain, api_key: apiKey });
    if (first) params.set("first_name", first);
    if (last) params.set("last_name", last);
    const data = await fetchJson(`https://api.hunter.io/v2/email-finder?${params.toString()}`);
    const found = data?.data;
    if (!found) return candidate;
    return {
      ...candidate,
      email: candidate.email || found.email || null,
      linkedin: candidate.linkedin || found.linkedin || null,
      confidence: found.score != null ? Number(found.score) / 100 : candidate.confidence,
    };
  }
}

/* -------------------------- Intent sources --------------------------- */

async function searchX(apiKey: string, opts: DiscoverOptions): Promise<DiscoveredCandidate[]> {
  const query = `${opts.query} lang:en -is:retweet`;
  const params = new URLSearchParams({
    query,
    max_results: String(Math.min(Math.max(opts.maxResults, 10), 50)),
    "tweet.fields": "created_at",
    expansions: "author_id",
    "user.fields": "name,username,url",
  });
  const data = await fetchJson(`https://api.x.com/2/tweets/search/recent?${params.toString()}`, {
    headers: { Authorization: `Bearer ${apiKey}` },
  });
  const users = new Map<string, any>(
    (data?.includes?.users ?? []).map((u: any) => [u.id, u])
  );
  return (data?.data ?? []).map((tweet: any) => {
    const user = users.get(tweet.author_id);
    const handle = user?.username ? String(user.username) : "unknown";
    const text = String(tweet.text ?? "").slice(0, 240);
    return {
      name: user?.name ? String(user.name) : `@${handle}`,
      company: user?.name ? String(user.name) : `@${handle}`,
      reason: `Intent signal on X: “${text}”`,
      sourcePlatform: "X",
      sourceUrl: `https://x.com/${handle}/status/${tweet.id}`,
      externalId: String(tweet.id),
      publishedAt: tweet.created_at ? String(tweet.created_at) : null,
      linkedin: null,
      verified: false,
      confidence: 0.4,
    };
  });
}

async function searchYouTube(apiKey: string, opts: DiscoverOptions): Promise<DiscoveredCandidate[]> {
  const params = new URLSearchParams({
    part: "snippet",
    q: opts.query,
    type: "channel",
    maxResults: String(Math.min(Math.max(opts.maxResults, 1), 20)),
    key: apiKey,
  });
  const data = await fetchJson(`https://www.googleapis.com/youtube/v3/search?${params.toString()}`);
  return (data?.items ?? []).map((item: any) => {
    const title = String(item?.snippet?.title ?? "YouTube channel");
    const channelId = String(item?.id?.channelId ?? "");
    const description = String(item?.snippet?.description ?? "").slice(0, 200);
    return {
      name: title,
      company: title,
      reason: `Intent signal on YouTube: ${description || title}`,
      sourcePlatform: "YouTube",
      sourceUrl: channelId ? `https://www.youtube.com/channel/${channelId}` : null,
      externalId: channelId || null,
      publishedAt: item?.snippet?.publishedAt ? String(item.snippet.publishedAt) : null,
      verified: false,
      confidence: 0.4,
    };
  });
}

async function searchReddit(
  clientId: string,
  clientSecret: string,
  opts: DiscoverOptions
): Promise<DiscoveredCandidate[]> {
  const tokenRes = await fetch("https://www.reddit.com/api/v1/access_token", {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString("base64")}`,
      "User-Agent": "LeadResearch/1.0",
    },
    redirect:"error",
    body: "grant_type=client_credentials",
    signal: AbortSignal.timeout(12000),
  });
  if (!tokenRes.ok) throw new Error(`Reddit auth HTTP ${tokenRes.status}`);
  const tokenData = await tokenRes.json();
  const params = new URLSearchParams({
    q: opts.query,
    limit: String(Math.min(Math.max(opts.maxResults, 1), 20)),
    sort: "new",
  });
  const data = await fetchJson(`https://oauth.reddit.com/search?${params.toString()}`, {
    headers: {
      Authorization: `Bearer ${tokenData.access_token}`,
      "User-Agent": "LeadResearch/1.0",
    },
  });
  return (data?.data?.children ?? []).map((child: any) => {
    const post = child?.data ?? {};
    const title = String(post.title ?? "Reddit discussion");
    return {
      name: String(post.author ?? "reddit user"),
      company: String(post.subreddit ?? "Reddit"),
      reason: `Intent signal on Reddit: ${title.slice(0, 200)}`,
      sourcePlatform: "Reddit",
      sourceUrl: post.permalink ? `https://www.reddit.com${post.permalink}` : null,
      externalId: String(post.id ?? ""),
      publishedAt:
        typeof post.created_utc === "number"
          ? new Date(post.created_utc * 1000).toISOString()
          : null,
      verified: false,
      confidence: 0.35,
    };
  });
}

/* --------------------------- Orchestration --------------------------- */

export async function discoverRealCandidates(opts: DiscoverOptions): Promise<DiscoverResult> {
  const candidates: DiscoveredCandidate[] = [];
  const sources: string[] = [];
  const errors: string[] = [];
  const completed: string[] = [];

  async function source(key:string) {
    if (!opts.allowedProviders.includes(key)) return null;
    try {
      const value=await resolveDataSource(key,opts.tenantId);
      if (!value.enabled || !value.secret || (key==="reddit" && !value.secondary)) {
        errors.push(key+": credential unavailable or disabled");
        return null;
      }
      return value;
    } catch { errors.push(key+": credential resolution failed"); return null; }
  }
  const places = await source("google_places");
  if (places?.secret && (await meteredDataSourceCall(opts.tenantId, "google_places"))) {
    try {
      const found = await searchGooglePlaces(places.secret, opts);
      candidates.push(...found);
      completed.push("Google Maps");
      if (found.length) sources.push("Google Maps");
    } catch (e: any) {
      errors.push(`Google Places: ${safeProviderError(e)}`);
    }
  } else if (places?.secret) errors.push("Places quota or configuration blocked the request.");

  // Enrichment is separately approved and metered.
  const apollo = await source("apollo");
  const hunter = await source("hunter");

  for (const candidate of candidates.slice(0, 20)) {
    // No automatic requests to arbitrary business sites from provider results.
    if (apollo?.secret && candidate.website) {
      if(!await meteredDataSourceCall(opts.tenantId,"apollo")) errors.push("Apollo quota or configuration blocked the request.");
      else
      try { Object.assign(candidate, await enrichWithApollo(candidate, apollo.secret)); }
      catch(e) { errors.push("Apollo: "+safeProviderError(e)); }
    }
    if (
      hunter?.secret &&
      candidate.website &&
      !candidate.email
    ) {
      if(!await meteredDataSourceCall(opts.tenantId,"hunter")) errors.push("Hunter quota or configuration blocked the request.");
      else
      try { Object.assign(candidate, await enrichWithHunter(candidate, hunter.secret)); }
      catch(e) { errors.push("Hunter: "+safeProviderError(e)); }
    }
  }

  // Intent sources are opt-in and return signals, not verified contacts.
  const x = await source("x");
  if (x?.secret && (await meteredDataSourceCall(opts.tenantId, "x"))) {
    try {
      const found = await searchX(x.secret, opts);
      candidates.push(...found);
      completed.push("X");
      if (found.length) sources.push("X");
    } catch (e: any) {
      errors.push(`X API: ${safeProviderError(e)}`);
    }
  } else if (x?.secret) errors.push("X quota or configuration blocked the request.");

  const youtube = await source("youtube");
  if (youtube?.secret && (await meteredDataSourceCall(opts.tenantId, "youtube"))) {
    try {
      const found = await searchYouTube(youtube.secret, opts);
      candidates.push(...found);
      completed.push("YouTube");
      if (found.length) sources.push("YouTube");
    } catch (e: any) {
      errors.push(`YouTube API: ${safeProviderError(e)}`);
    }
  } else if (youtube?.secret) errors.push("YouTube quota or configuration blocked the request.");

  const reddit = await source("reddit");
  if (reddit?.secret && reddit.secondary && (await meteredDataSourceCall(opts.tenantId, "reddit"))) {
    try {
      const found = await searchReddit(reddit.secret, reddit.secondary, opts);
      candidates.push(...found);
      completed.push("Reddit");
      if (found.length) sources.push("Reddit");
    } catch (e: any) {
      errors.push(`Reddit API: ${safeProviderError(e)}`);
    }
  } else if (reddit?.secret) errors.push("Reddit quota or configuration blocked the request.");

  return {
    candidates: candidates.slice(0, Math.min(Math.max(opts.maxResults, 1), 20)),
    sources,
    errors,
    completed,
    usedLive: candidates.length > 0,
  };
}
