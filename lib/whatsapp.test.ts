import { describe, expect, it, vi } from "vitest";
import {
  buildWhatsAppTextPayload,
  findConfigByPhoneNumberId,
  findConfigBySignature,
  findConfigByVerifyToken,
  nextDeliveryStatus,
  normalizePhone,
  parseWhatsAppWebhook,
  phoneMatchSuffix,
  sendWhatsAppTextViaGraph,
  validateWhatsAppText,
  verifyWhatsAppSignature,
  whatsAppDailyCap,
  whatsAppMessageText,
  whatsAppSignature,
  type WhatsAppConfig,
} from "@/lib/whatsapp";

const config: WhatsAppConfig = {
  tenantId: "tenant-1",
  rowId: "row-1",
  phoneNumberId: "1234567890",
  businessAccountId: null,
  accessToken: "token",
  appSecret: "app-secret",
  verifyToken: "verify-me",
  enabled: true,
};

describe("phone handling", () => {
  it("normalizes to digits and matches on the last 10", () => {
    expect(normalizePhone("+91 98765-43210")).toBe("919876543210");
    expect(normalizePhone(null)).toBe("");
    expect(phoneMatchSuffix("+91 98765 43210")).toBe("9876543210");
    expect(phoneMatchSuffix("9876543210")).toBe("9876543210");
    expect(phoneMatchSuffix("12345")).toBeNull();
    expect(phoneMatchSuffix("")).toBeNull();
  });
});

describe("message text rules", () => {
  it("validates empty and oversized text", () => {
    expect(validateWhatsAppText("hello")).toBeNull();
    expect(validateWhatsAppText("   ")).toMatch(/empty/);
    expect(validateWhatsAppText("x".repeat(4097))).toMatch(/4096/);
  });

  it("reads the platform cap from the environment with a safe default", () => {
    expect(whatsAppDailyCap({})).toBe(100);
    expect(whatsAppDailyCap({ WHATSAPP_DAILY_CAP_PER_TENANT: "25" })).toBe(25);
    expect(whatsAppDailyCap({ WHATSAPP_DAILY_CAP_PER_TENANT: "nope" })).toBe(100);
    expect(whatsAppDailyCap({ WHATSAPP_DAILY_CAP_PER_TENANT: "-3" })).toBe(100);
  });

  it("builds a Graph text payload", () => {
    const payload = buildWhatsAppTextPayload("+91 98765 43210", "Hi there");
    expect(payload).toEqual({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: "919876543210",
      type: "text",
      text: { preview_url: false, body: "Hi there" },
    });
  });
});

describe("signature verification", () => {
  it("accepts the right HMAC and rejects tampering", () => {
    const raw = '{"entry":[]}';
    const signature = `sha256=${whatsAppSignature(raw, "app-secret")}`;
    expect(verifyWhatsAppSignature(raw, signature, "app-secret")).toBe(true);
    expect(verifyWhatsAppSignature(raw, signature, "other-secret")).toBe(false);
    expect(verifyWhatsAppSignature(`${raw} `, signature, "app-secret")).toBe(false);
    expect(verifyWhatsAppSignature(raw, "", "app-secret")).toBe(false);
  });

  it("finds the config that signed the request", () => {
    const raw = '{"entry":[]}';
    const signature = `sha256=${whatsAppSignature(raw, "app-secret")}`;
    expect(findConfigBySignature(raw, signature, [config])?.tenantId).toBe("tenant-1");
    expect(findConfigBySignature(raw, "sha256=deadbeef", [config])).toBeNull();
  });

  it("matches verify tokens and phone number ids", () => {
    expect(findConfigByVerifyToken("verify-me", [config])?.tenantId).toBe("tenant-1");
    expect(findConfigByVerifyToken("nope", [config])).toBeNull();
    expect(findConfigByPhoneNumberId("1234567890", [config])?.tenantId).toBe("tenant-1");
    expect(findConfigByPhoneNumberId("999", [config])).toBeNull();
  });
});

describe("webhook parsing", () => {
  const payload = {
    object: "whatsapp_business_account",
    entry: [
      {
        id: "waba-1",
        changes: [
          {
            field: "messages",
            value: {
              messaging_product: "whatsapp",
              metadata: { display_phone_number: "15550001111", phone_number_id: "1234567890" },
              contacts: [{ profile: { name: "Asha Rao" }, wa_id: "919876543210" }],
              messages: [
                {
                  from: "919876543210",
                  id: "wamid.ABC",
                  timestamp: "1765718400",
                  type: "text",
                  text: { body: "Interested, send pricing" },
                },
                {
                  from: "919876543210",
                  id: "wamid.DEF",
                  timestamp: "1765718401",
                  type: "interactive",
                  interactive: { button_reply: { id: "yes", title: "Yes, call me" } },
                },
              ],
              statuses: [
                {
                  id: "wamid.OUT1",
                  status: "delivered",
                  timestamp: "1765718500",
                  recipient_id: "919876543210",
                },
              ],
            },
          },
        ],
      },
    ],
  };

  it("extracts messages, contact names and statuses", () => {
    const parsed = parseWhatsAppWebhook(payload);
    expect(parsed.messages).toHaveLength(2);
    expect(parsed.messages[0]).toMatchObject({
      id: "wamid.ABC",
      from: "919876543210",
      phoneNumberId: "1234567890",
      profileName: "Asha Rao",
      type: "text",
      text: "Interested, send pricing",
    });
    expect(parsed.messages[0].timestamp?.toISOString()).toBe("2025-12-14T13:20:00.000Z");
    expect(parsed.messages[1].text).toBe("Yes, call me");
    expect(parsed.statuses[0]).toMatchObject({
      id: "wamid.OUT1",
      status: "delivered",
      recipientId: "919876543210",
    });
  });

  it("ignores non-message fields and malformed payloads", () => {
    expect(parseWhatsAppWebhook(null)).toEqual({ messages: [], statuses: [] });
    expect(
      parseWhatsAppWebhook({
        entry: [{ changes: [{ field: "account_update", value: {} }] }],
      })
    ).toEqual({ messages: [], statuses: [] });
  });

  it("labels unsupported content without inventing text", () => {
    expect(whatsAppMessageText({ type: "image" })).toBe("[image]");
    expect(whatsAppMessageText({ type: "document", document: { filename: "q.pdf" } })).toBe(
      "[document: q.pdf]"
    );
    expect(whatsAppMessageText({ type: "audio" })).toBe("[audio]");
    expect(whatsAppMessageText({ type: "mystery" })).toBe("[mystery]");
    expect(whatsAppMessageText({ type: "text", text: { body: "hi" } })).toBe("hi");
  });
});

describe("Graph send", () => {
  it("posts the payload and returns the provider message id", async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(JSON.stringify({ messages: [{ id: "wamid.SENT1" }] }), { status: 200 })
    ) as unknown as typeof fetch;
    const result = await sendWhatsAppTextViaGraph({
      phoneNumberId: "1234567890",
      accessToken: "token",
      to: "919876543210",
      body: "Hello",
      fetchImpl,
    });
    expect(result).toEqual({ ok: true, providerMessageId: "wamid.SENT1", httpStatus: 200 });
    const [url, init] = (fetchImpl as any).mock.calls[0];
    expect(String(url)).toContain("/1234567890/messages");
    expect(init.headers.Authorization).toBe("Bearer token");
    expect(JSON.parse(init.body).text.body).toBe("Hello");
  });

  it("surfaces provider errors honestly", async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(JSON.stringify({ error: { message: "Invalid token" } }), { status: 401 })
    ) as unknown as typeof fetch;
    const result = await sendWhatsAppTextViaGraph({
      phoneNumberId: "1234567890",
      accessToken: "bad",
      to: "919876543210",
      body: "Hello",
      fetchImpl,
    });
    expect(result.ok).toBe(false);
    expect(result.httpStatus).toBe(401);
    expect(result.error).toBe("Invalid token");
  });

  it("refuses a recipient without a phone number", async () => {
    const result = await sendWhatsAppTextViaGraph({
      phoneNumberId: "1",
      accessToken: "t",
      to: "",
      body: "Hi",
    });
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/phone/);
  });
});

describe("delivery status ordering", () => {
  it("moves forward only and never resurrects a failure", () => {
    expect(nextDeliveryStatus("provider_accepted", "sent")).toBeNull();
    expect(nextDeliveryStatus("provider_accepted", "delivered")).toBe("delivered");
    expect(nextDeliveryStatus("delivered", "read")).toBe("read");
    expect(nextDeliveryStatus("read", "delivered")).toBeNull();
    expect(nextDeliveryStatus("provider_accepted", "failed")).toBe("failed");
    expect(nextDeliveryStatus("read", "failed")).toBeNull();
    expect(nextDeliveryStatus("failed", "delivered")).toBeNull();
    expect(nextDeliveryStatus("provider_accepted", "weird")).toBeNull();
  });
});
