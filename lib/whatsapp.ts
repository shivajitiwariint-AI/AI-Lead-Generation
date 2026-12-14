import { createHash, createHmac, timingSafeEqual } from "crypto";
import { prisma } from "@/lib/prisma";
import { decryptSecret, encryptSecret } from "@/lib/encryption";
import { recordAudit, recordLeadActivity } from "@/lib/activity";
import { applyReplyStopConditions, analyzeReply } from "@/lib/replies";
import { emailContentHash, startOfUtcDay } from "@/lib/email-policy";

/**
 * WhatsApp Business (Cloud API) integration - Master Phase 13 (optional).
 *
 * Honest behaviour:
 *  - inbound messages are accepted only from a signed Meta webhook and mapped
 *    to a tenant by phone_number_id (no cross-tenant guessing);
 *  - outbound messages go through the same Message approval lifecycle as
 *    email (content-hash bound), require consent or a customer-initiated
 *    thread, a suppression check and a configured tenant credential;
 *  - "provider_accepted" is never claimed as delivered; delivery/read/failed
 *    states come only from provider status webhooks;
 *  - nothing is simulated: without credentials the send reports
 *    configurationRequired instead of pretending to deliver.
 */

export const WHATSAPP_TEXT_MAX = 4096;
export const GRAPH_API_VERSION = "v20.0";
/** Message.status values for outbound WhatsApp messages, weakest to strongest. */
const DELIVERY_RANK: Record<string, number> = {
  draft: 0,
  pending_review: 0,
  approved: 0,
  sending: 1,
  provider_accepted: 1,
  sent: 1,
  delivered: 2,
  read: 3,
  failed: 4,
};

export function whatsAppDailyCap(env: Record<string, string | undefined> = process.env): number {
  const parsed = parseInt((env.WHATSAPP_DAILY_CAP_PER_TENANT ?? "").trim(), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 100;
}

export function validateWhatsAppText(body: string | null | undefined): string | null {
  const text = String(body ?? "").trim();
  if (!text) return "The message is empty.";
  if (text.length > WHATSAPP_TEXT_MAX) {
    return `WhatsApp text messages are limited to ${WHATSAPP_TEXT_MAX} characters.`;
  }
  return null;
}

// ---------------------------------------------------------------------
// Phone handling
// ---------------------------------------------------------------------

/** Digits only (WhatsApp sends wa_id without '+'). */
export function normalizePhone(input: string | null | undefined): string {
  return String(input ?? "").replace(/[^\d]/g, "");
}

/**
 * The suffix used to match a lead's stored phone. Last 10 digits covers
 * country-code variations (e.g. +91 98765 43210 vs 9876543210) while still
 * requiring a real number.
 */
export function phoneMatchSuffix(phone: string | null | undefined): string | null {
  const digits = normalizePhone(phone);
  if (digits.length < 7) return null;
  return digits.slice(-10);
}

export function phoneContactHash(phone: string): string {
  return createHash("sha256").update(normalizePhone(phone)).digest("hex");
}

// ---------------------------------------------------------------------
// Tenant configuration (Integration provider "whatsapp")
// ---------------------------------------------------------------------

export const WHATSAPP_PROVIDER = "whatsapp";

export interface WhatsAppConfig {
  tenantId: string;
  rowId: string;
  phoneNumberId: string;
  businessAccountId: string | null;
  accessToken: string | null;
  appSecret: string | null;
  verifyToken: string | null;
  enabled: boolean;
}

export interface WhatsAppConfigInput {
  phoneNumberId: string;
  businessAccountId?: string | null;
  accessToken?: string | null;
  appSecret?: string | null;
  verifyToken?: string | null;
  enabled?: boolean;
}

function decryptOrNull(value: unknown): string | null {
  if (typeof value !== "string" || !value) return null;
  try {
    return decryptSecret(value);
  } catch {
    return null;
  }
}

function parseStoredConfig(
  tenantId: string,
  rowId: string,
  configRef: string | null
): WhatsAppConfig | null {
  if (!configRef) return null;
  try {
    const raw = JSON.parse(configRef) as Record<string, unknown>;
    const phoneNumberId = String(raw.phoneNumberId ?? "").trim();
    if (!phoneNumberId) return null;
    return {
      tenantId,
      rowId,
      phoneNumberId,
      businessAccountId: raw.businessAccountId ? String(raw.businessAccountId) : null,
      accessToken: decryptOrNull(raw.encryptedAccessToken),
      appSecret: decryptOrNull(raw.encryptedAppSecret),
      verifyToken: decryptOrNull(raw.encryptedVerifyToken),
      enabled: raw.enabled !== false,
    };
  } catch {
    return null;
  }
}

export async function loadWhatsAppConfigs(): Promise<WhatsAppConfig[]> {
  const rows = await prisma.integration.findMany({
    where: { provider: WHATSAPP_PROVIDER },
    orderBy: { createdAt: "asc" },
  });
  return rows
    .map((row) => parseStoredConfig(row.tenantId, row.id, row.configRef))
    .filter((config): config is WhatsAppConfig => Boolean(config));
}

export async function loadWhatsAppConfig(tenantId: string): Promise<WhatsAppConfig | null> {
  const row = await prisma.integration.findFirst({
    where: { tenantId, provider: WHATSAPP_PROVIDER },
    orderBy: { createdAt: "asc" },
  });
  if (!row) return null;
  const config = parseStoredConfig(tenantId, row.id, row.configRef);
  return config ? { ...config, enabled: config.enabled && row.status === "connected" } : null;
}

/**
 * Merge an update into the stored JSON. Secrets are only re-encrypted when a
 * new value is supplied; an empty string keeps the existing secret, `null`
 * explicitly clears it. Plaintext is never persisted.
 */
export function mergeWhatsAppConfig(
  existingConfigRef: string | null,
  input: WhatsAppConfigInput
): string {
  let raw: Record<string, unknown> = {};
  if (existingConfigRef) {
    try {
      raw = JSON.parse(existingConfigRef) as Record<string, unknown>;
    } catch {
      raw = {};
    }
  }
  const setSecret = (key: string, value: string | null | undefined) => {
    if (value === undefined || value === "") return;
    if (value === null) delete raw[key];
    else raw[key] = encryptSecret(value);
  };
  raw.phoneNumberId = input.phoneNumberId.trim();
  if (input.businessAccountId !== undefined) {
    raw.businessAccountId = input.businessAccountId?.trim() || null;
  }
  setSecret("encryptedAccessToken", input.accessToken);
  setSecret("encryptedAppSecret", input.appSecret);
  setSecret("encryptedVerifyToken", input.verifyToken);
  if (input.enabled !== undefined) raw.enabled = input.enabled;
  return JSON.stringify(raw);
}

/** Never return plaintext secrets to the client. */
export function maskWhatsAppConfig(config: WhatsAppConfig | null) {
  if (!config) {
    return {
      configured: false,
      enabled: false,
      phoneNumberId: null,
      businessAccountId: null,
      hasAccessToken: false,
      hasAppSecret: false,
      hasVerifyToken: false,
    };
  }
  return {
    configured: true,
    enabled: config.enabled,
    phoneNumberId: config.phoneNumberId,
    businessAccountId: config.businessAccountId,
    hasAccessToken: Boolean(config.accessToken),
    hasAppSecret: Boolean(config.appSecret),
    hasVerifyToken: Boolean(config.verifyToken),
  };
}

// ---------------------------------------------------------------------
// Signature / verification
// ---------------------------------------------------------------------

export function whatsAppSignature(raw: string, secret: string): string {
  return createHmac("sha256", secret).update(raw).digest("hex");
}

export function verifyWhatsAppSignature(
  raw: string,
  signature: string | null | undefined,
  secret: string
): boolean {
  const provided = String(signature ?? "").replace(/^sha256=/i, "").trim().toLowerCase();
  const expected = whatsAppSignature(raw, secret);
  if (!provided || provided.length !== expected.length) return false;
  try {
    return timingSafeEqual(Buffer.from(provided, "utf8"), Buffer.from(expected, "utf8"));
  } catch {
    return false;
  }
}

export function findConfigBySignature(
  raw: string,
  signature: string | null | undefined,
  configs: WhatsAppConfig[]
): WhatsAppConfig | null {
  for (const config of configs) {
    if (config.appSecret && verifyWhatsAppSignature(raw, signature, config.appSecret)) {
      return config;
    }
  }
  return null;
}

export function findConfigByVerifyToken(
  token: string,
  configs: WhatsAppConfig[]
): WhatsAppConfig | null {
  if (!token) return null;
  return (
    configs.find(
      (config) => config.verifyToken && safeTokenEqual(token, config.verifyToken)
    ) ?? null
  );
}

/** Constant-time comparison for webhook verify tokens. */
export function safeTokenEqual(provided: string, expected: string): boolean {
  if (!provided || !expected) return false;
  const a = createHash("sha256").update(provided).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

export function findConfigByPhoneNumberId(
  phoneNumberId: string,
  configs: WhatsAppConfig[]
): WhatsAppConfig | null {
  const id = String(phoneNumberId ?? "").trim();
  if (!id) return null;
  return configs.find((config) => config.phoneNumberId === id) ?? null;
}

// ---------------------------------------------------------------------
// Webhook payloads
// ---------------------------------------------------------------------

export interface WhatsAppInboundMessage {
  id: string;
  from: string;
  phoneNumberId: string;
  profileName: string | null;
  type: string;
  text: string;
  timestamp: Date | null;
}

export interface WhatsAppDeliveryStatus {
  id: string;
  status: string;
  recipientId: string;
  phoneNumberId: string;
  timestamp: Date | null;
}

export interface ParsedWhatsAppWebhook {
  messages: WhatsAppInboundMessage[];
  statuses: WhatsAppDeliveryStatus[];
}

function toDate(seconds: unknown): Date | null {
  const n = Number(seconds);
  if (!Number.isFinite(n) || n <= 0) return null;
  const date = new Date(n * 1000);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Human-readable text for supported message types (never invents content). */
export function whatsAppMessageText(message: any): string {
  const type = String(message?.type ?? "unknown");
  switch (type) {
    case "text":
      return String(message?.text?.body ?? "");
    case "button":
      return String(message?.button?.text ?? "");
    case "interactive":
      return String(
        message?.interactive?.button_reply?.title ??
          message?.interactive?.list_reply?.title ??
          ""
      );
    case "image":
      return message?.image?.caption ? `[image] ${message.image.caption}` : "[image]";
    case "video":
      return message?.video?.caption ? `[video] ${message.video.caption}` : "[video]";
    case "document":
      return message?.document?.caption
        ? `[document] ${message.document.caption}`
        : `[document${message?.document?.filename ? `: ${message.document.filename}` : ""}]`;
    case "audio":
      return "[audio]";
    case "sticker":
      return "[sticker]";
    case "location":
      return `[location] ${message?.location?.latitude ?? "?"}, ${message?.location?.longitude ?? "?"}`;
    case "contacts":
      return "[contact card]";
    case "reaction":
      return `[reaction ${message?.reaction?.emoji ?? ""}]`.trim();
    default:
      return `[${type}]`;
  }
}

/** Extract inbound messages and delivery statuses from a Cloud API payload. */
export function parseWhatsAppWebhook(body: unknown): ParsedWhatsAppWebhook {
  const messages: WhatsAppInboundMessage[] = [];
  const statuses: WhatsAppDeliveryStatus[] = [];
  const entries = Array.isArray((body as any)?.entry) ? (body as any).entry : [];
  for (const entry of entries) {
    const changes = Array.isArray(entry?.changes) ? entry.changes : [];
    for (const change of changes) {
      if (change?.field !== "messages") continue;
      const value = change?.value ?? {};
      const phoneNumberId = String(value?.metadata?.phone_number_id ?? "");
      const contacts: any[] = Array.isArray(value?.contacts) ? value.contacts : [];
      const profileByWaId = new Map<string, string>();
      for (const contact of contacts) {
        const waId = normalizePhone(contact?.wa_id);
        const name = contact?.profile?.name;
        if (waId && name) profileByWaId.set(waId, String(name).slice(0, 200));
      }
      const rawMessages: any[] = Array.isArray(value?.messages) ? value.messages : [];
      for (const message of rawMessages) {
        const id = String(message?.id ?? "").slice(0, 255);
        const from = normalizePhone(message?.from);
        if (!id || !from) continue;
        messages.push({
          id,
          from,
          phoneNumberId,
          profileName: profileByWaId.get(from) ?? null,
          type: String(message?.type ?? "unknown"),
          text: whatsAppMessageText(message).slice(0, 100_000),
          timestamp: toDate(message?.timestamp),
        });
      }
      const rawStatuses: any[] = Array.isArray(value?.statuses) ? value.statuses : [];
      for (const status of rawStatuses) {
        const id = String(status?.id ?? "");
        if (!id) continue;
        statuses.push({
          id,
          status: String(status?.status ?? ""),
          recipientId: normalizePhone(status?.recipient_id),
          phoneNumberId,
          timestamp: toDate(status?.timestamp),
        });
      }
    }
  }
  return { messages, statuses };
}

// ---------------------------------------------------------------------
// Outbound provider call
// ---------------------------------------------------------------------

export function buildWhatsAppTextPayload(to: string, body: string) {
  return {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to: normalizePhone(to),
    type: "text",
    text: { preview_url: false, body: String(body).slice(0, WHATSAPP_TEXT_MAX) },
  };
}

export interface WhatsAppGraphResult {
  ok: boolean;
  providerMessageId?: string;
  error?: string;
  httpStatus?: number;
}

export async function sendWhatsAppTextViaGraph(params: {
  phoneNumberId: string;
  accessToken: string;
  to: string;
  body: string;
  fetchImpl?: typeof fetch;
}): Promise<WhatsAppGraphResult> {
  const fetchImpl = params.fetchImpl ?? fetch;
  const to = normalizePhone(params.to);
  if (!to) return { ok: false, error: "Recipient has no phone number" };
  try {
    const res = await fetchImpl(
      `https://graph.facebook.com/${GRAPH_API_VERSION}/${encodeURIComponent(params.phoneNumberId)}/messages`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${params.accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(buildWhatsAppTextPayload(to, params.body)),
        signal: AbortSignal.timeout(15000),
      }
    );
    const data: any = await res.json().catch(() => null);
    if (!res.ok) {
      return {
        ok: false,
        httpStatus: res.status,
        error: String(data?.error?.message ?? `HTTP ${res.status}`).slice(0, 300),
      };
    }
    const providerMessageId = data?.messages?.[0]?.id;
    if (!providerMessageId) {
      return { ok: false, httpStatus: res.status, error: "Provider did not return a message id" };
    }
    return { ok: true, providerMessageId: String(providerMessageId), httpStatus: res.status };
  } catch (err: any) {
    return { ok: false, error: String(err?.message ?? "Network error").slice(0, 300) };
  }
}

// ---------------------------------------------------------------------
// Inbound persistence
// ---------------------------------------------------------------------

async function claimEvent(tenantId: string, provider: string, externalEventId: string) {
  const key = `${provider}:${externalEventId}`.slice(0, 255);
  const existing = await prisma.webhookEvent.findUnique({
    where: { externalEventId: key },
    select: { id: true },
  });
  if (existing) return false;
  try {
    await prisma.webhookEvent.create({
      data: { tenantId, provider, externalEventId: key, processedAt: new Date() },
    });
    return true;
  } catch {
    return false; // concurrent delivery: the unique index decides the winner
  }
}

export interface InboundWhatsAppResult {
  duplicate: boolean;
  matched: boolean;
  leadId: string | null;
  messageId?: string;
  intent?: string;
  canceledFollowups?: number;
}

export async function handleInboundWhatsAppMessage(
  config: WhatsAppConfig,
  message: WhatsAppInboundMessage
): Promise<InboundWhatsAppResult> {
  const claimed = await claimEvent(config.tenantId, "whatsapp_message", message.id);
  if (!claimed) return { duplicate: true, matched: false, leadId: null };

  const suffix = phoneMatchSuffix(message.from);
  const lead = suffix
    ? await prisma.lead.findFirst({
        where: { tenantId: config.tenantId, phone: { contains: suffix } },
        select: { id: true, status: true },
      })
    : null;

  const classification = await analyzeReply({
    tenantId: config.tenantId,
    subject: null,
    body: message.text,
  });

  const inbound = await prisma.message.create({
    data: {
      tenantId: config.tenantId,
      leadId: lead?.id ?? null,
      channel: "whatsapp",
      direction: "inbound",
      status: "received",
      subject: null,
      body: message.text.slice(0, 100_000) || null,
      fromAddress: message.from.slice(0, 255),
      toAddress: config.phoneNumberId.slice(0, 255),
      generatedBy: "manual",
      meta: {
        inbound: true,
        providerMessageId: message.id,
        profileName: message.profileName,
        whatsappType: message.type,
        receivedAt: (message.timestamp ?? new Date()).toISOString(),
        classification: classification as any,
      } as any,
    },
  });

  let canceledFollowups = 0;
  if (lead) {
    const stop = await applyReplyStopConditions({
      tenantId: config.tenantId,
      leadId: lead.id,
      currentStatus: lead.status,
      intent: classification.intent,
    });
    canceledFollowups = stop.canceledFollowups;

    if (classification.intent === "unsubscribe") {
      const contactHash = phoneContactHash(message.from);
      await prisma.suppressionEntry.upsert({
        where: { tenantId_contactHash: { tenantId: config.tenantId, contactHash } },
        update: { reason: "unsubscribed via WhatsApp", channel: "whatsapp" },
        create: {
          tenantId: config.tenantId,
          contactHash,
          reason: "unsubscribed via WhatsApp",
          channel: "whatsapp",
        },
      });
    }

    await recordLeadActivity({
      tenantId: config.tenantId,
      leadId: lead.id,
      actorId: null,
      activityType: "whatsapp_replied",
      payload: {
        messageId: inbound.id,
        intent: classification.intent,
        sentiment: classification.sentiment,
        urgency: classification.urgency,
        suggestedAction: classification.suggestedAction,
        summary: classification.summary,
        source: classification.source,
      },
    }).catch(() => {});
  }

  await recordAudit({
    tenantId: config.tenantId,
    actorType: "system",
    action: classification.intent === "unsubscribe" ? "whatsapp.unsubscribed" : "whatsapp.replied",
    category: "email",
    targetType: "message",
    targetId: inbound.id,
    metadata: {
      from: message.from,
      leadId: lead?.id ?? null,
      intent: classification.intent,
      matched: Boolean(lead),
      canceledFollowups,
      providerMessageId: message.id,
    },
  }).catch(() => {});

  return {
    duplicate: false,
    matched: Boolean(lead),
    leadId: lead?.id ?? null,
    messageId: inbound.id,
    intent: classification.intent,
    canceledFollowups,
  };
}

/**
 * Apply a provider status webhook. Delivery states only move forward
 * (read never regresses to delivered); "sent" is already represented by
 * provider_accepted and changes nothing.
 */
export function nextDeliveryStatus(current: string, incoming: string): string | null {
  const next =
    incoming === "delivered"
      ? "delivered"
      : incoming === "read"
        ? "read"
        : incoming === "failed"
          ? "failed"
          : null;
  if (!next) return null;
  if (next === "failed") return current === "read" ? null : "failed";
  return (DELIVERY_RANK[next] ?? 0) > (DELIVERY_RANK[current] ?? 0) ? next : null;
}

export async function applyWhatsAppDeliveryStatus(
  tenantId: string,
  status: WhatsAppDeliveryStatus
): Promise<boolean> {
  const outbound = await prisma.message.findFirst({
    where: {
      tenantId,
      channel: "whatsapp",
      direction: "outbound",
      meta: { path: "$.providerMessageId", equals: status.id } as any,
    },
    select: { id: true, status: true, meta: true },
  });
  if (!outbound) return false;

  const next = nextDeliveryStatus(outbound.status, status.status);
  if (!next) return false;

  await prisma.message.update({
    where: { id: outbound.id },
    data: {
      status: next,
      ...(next === "failed"
        ? {
            rejectedAt: new Date(),
            rejectionReason: "WhatsApp provider reported a delivery failure",
          }
        : {}),
      meta: {
        ...((outbound.meta as Record<string, unknown> | null) ?? {}),
        deliveryStatus: status.status,
        deliveryUpdatedAt: (status.timestamp ?? new Date()).toISOString(),
      } as any,
    },
  });
  return true;
}

// ---------------------------------------------------------------------
// Approved outbound send
// ---------------------------------------------------------------------

export interface WhatsAppSendResult {
  sent: boolean;
  simulated: false;
  reason?: string;
  status?: string;
  configurationRequired?: boolean;
  dailyCapReached?: boolean;
  approvalInvalidated?: boolean;
  providerMessageId?: string;
}

export async function sendWhatsAppMessage(params: {
  tenantId: string;
  messageId: string;
  actorId?: string | null;
}): Promise<WhatsAppSendResult> {
  const { tenantId, messageId } = params;
  const message = await prisma.message.findFirst({ where: { id: messageId, tenantId } });
  if (!message) throw new Error("Message not found");
  if (message.channel !== "whatsapp") throw new Error("Not a WhatsApp message");

  if (message.status !== "approved") {
    return {
      sent: false,
      simulated: false,
      status: message.status,
      reason: "WhatsApp messages must be approved before sending.",
    };
  }

  const metaObj = (message.meta as Record<string, any> | null) ?? {};
  const currentHash = emailContentHash({
    toAddress: message.toAddress,
    subject: null,
    body: message.body,
  });
  if (metaObj.contentHash && metaObj.contentHash !== currentHash) {
    const { contentHash: _drop, ...metaRest } = metaObj;
    await prisma.message.update({
      where: { id: message.id },
      data: {
        status: "pending_review",
        approvedBy: null,
        approvedAt: null,
        meta: { ...metaRest, approvalInvalidatedAt: new Date().toISOString() } as any,
      },
    });
    await prisma.approvalItem.create({
      data: {
        tenantId,
        itemType: "whatsapp",
        itemRefId: message.id,
        title: `Re-approval needed: WhatsApp to ${message.toAddress}`,
        summary: (message.body ?? "").slice(0, 120),
        payload: { messageId: message.id, leadId: message.leadId, to: message.toAddress },
        status: "pending",
      },
    });
    await recordAudit({
      tenantId,
      actorId: params.actorId ?? null,
      actorType: "system",
      action: "whatsapp.approval_invalidated",
      category: "security",
      targetType: "message",
      targetId: message.id,
      metadata: { to: message.toAddress, reason: "content changed after approval" },
    });
    return {
      sent: false,
      simulated: false,
      status: "pending_review",
      approvalInvalidated: true,
      reason: "Message content changed after approval - reapproval required.",
    };
  }

  const lead = message.leadId
    ? await prisma.lead.findFirst({
        where: { id: message.leadId, tenantId },
        select: { id: true, status: true, consentMarketing: true },
      })
    : null;
  if (!lead) {
    return { sent: false, simulated: false, reason: "Lead not found for this message." };
  }
  if (["unsubscribed", "won", "lost", "disqualified"].includes(lead.status)) {
    return {
      sent: false,
      simulated: false,
      reason: "Lead has opted out or the opportunity is closed.",
    };
  }

  // WhatsApp policy: a business may message after opt-in, or reply inside a
  // customer-initiated thread. Both are explicit, checkable facts.
  const customerInitiated = await prisma.message.findFirst({
    where: { tenantId, leadId: lead.id, channel: "whatsapp", direction: "inbound" },
    select: { id: true },
  });
  if (!lead.consentMarketing && !customerInitiated) {
    return {
      sent: false,
      simulated: false,
      reason:
        "Consent required: record marketing consent or wait for the customer to message first.",
    };
  }

  const contactHash = phoneContactHash(message.toAddress ?? "");
  const suppressed = await prisma.suppressionEntry.findFirst({
    where: { tenantId, contactHash },
  });
  if (suppressed) {
    await recordAudit({
      tenantId,
      actorId: params.actorId ?? null,
      actorType: "system",
      action: "whatsapp.send_blocked",
      category: "security",
      targetType: "message",
      targetId: message.id,
      metadata: { reason: "suppressed", suppressionReason: suppressed.reason },
    });
    return {
      sent: false,
      simulated: false,
      reason: `Recipient is suppressed (${suppressed.reason}) - outreach blocked.`,
    };
  }

  const config = await loadWhatsAppConfig(tenantId);
  if (!config || !config.enabled || !config.accessToken || !config.phoneNumberId) {
    return {
      sent: false,
      simulated: false,
      configurationRequired: true,
      reason: "WhatsApp is not configured for this workspace.",
    };
  }

  const cap = whatsAppDailyCap();
  const dayStart = startOfUtcDay(new Date());
  const sentToday = await prisma.message.count({
    where: {
      tenantId,
      channel: "whatsapp",
      direction: "outbound",
      OR: [
        {
          status: { in: ["provider_accepted", "sent", "delivered", "read"] },
          sentAt: { gte: dayStart },
        },
        { status: "sending", updatedAt: { gte: dayStart } },
      ],
    },
  });
  if (sentToday >= cap) {
    return {
      sent: false,
      simulated: false,
      dailyCapReached: true,
      reason: `Daily WhatsApp limit reached (${cap}).`,
    };
  }

  // Atomic claim: concurrent or repeated sends cannot double-send.
  const claimed = await prisma.message.updateMany({
    where: { id: message.id, tenantId, status: "approved" },
    data: { status: "sending" },
  });
  if (claimed.count === 0) {
    return { sent: false, simulated: false, reason: "Message is already being sent." };
  }

  const result = await sendWhatsAppTextViaGraph({
    phoneNumberId: config.phoneNumberId,
    accessToken: config.accessToken,
    to: message.toAddress ?? "",
    body: message.body ?? "",
  });

  if (!result.ok) {
    await prisma.message.update({
      where: { id: message.id },
      data: {
        status: "failed",
        rejectionReason: `WhatsApp send failed: ${result.error ?? "unknown"}`.slice(0, 500),
        meta: {
          ...metaObj,
          contentHash: currentHash,
          sendError: result.error ?? null,
          failedAt: new Date().toISOString(),
        } as any,
      },
    });
    await recordAudit({
      tenantId,
      actorId: params.actorId ?? null,
      actorType: "system",
      action: "whatsapp.send_failed",
      category: "email",
      targetType: "message",
      targetId: message.id,
      metadata: { error: result.error, httpStatus: result.httpStatus },
    });
    return { sent: false, simulated: false, status: "failed", reason: result.error };
  }

  const now = new Date();
  await prisma.message.update({
    where: { id: message.id },
    data: {
      status: "provider_accepted",
      sentAt: now,
      meta: {
        ...metaObj,
        contentHash: currentHash,
        providerMessageId: result.providerMessageId,
        deliveryStatus: "accepted",
      } as any,
    },
  });
  await prisma.lead.update({
    where: { id: lead.id },
    data: { lastContactedAt: now, lastAiActionAt: now },
  }).catch(() => {});

  await recordLeadActivity({
    tenantId,
    leadId: lead.id,
    actorId: params.actorId ?? null,
    activityType: "whatsapp_sent",
    payload: {
      messageId: message.id,
      providerMessageId: result.providerMessageId,
      delivery: "provider_accepted",
    },
  }).catch(() => {});
  await recordAudit({
    tenantId,
    actorId: params.actorId ?? null,
    actorType: "user",
    action: "whatsapp.sent",
    category: "email",
    targetType: "message",
    targetId: message.id,
    metadata: { leadId: lead.id, providerMessageId: result.providerMessageId },
  });

  return {
    sent: true,
    simulated: false,
    status: "provider_accepted",
    providerMessageId: result.providerMessageId,
  };
}
