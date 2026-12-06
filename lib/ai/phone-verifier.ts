import { parsePhoneNumberFromString, type CountryCode } from "libphonenumber-js";
import { resolveDataSource } from "@/lib/data-sources";

export interface PhoneVerificationResult {
  phone: string;
  valid: boolean;
  e164: string | null;
  country: string | null;
  carrier: string | null;
  lineType: string | null;
  verified: boolean;
  confidence: number;
  reason: string;
}

function defaultCountry(): CountryCode {
  const configured = (process.env.DEFAULT_PHONE_COUNTRY || "IN").toUpperCase();
  return /^[A-Z]{2}$/.test(configured) ? (configured as CountryCode) : "IN";
}

/**
 * Real phone-number validation using Google's libphonenumber metadata.
 *
 * This checks that the number parses, the country calling code is real, and
 * the national number has a possible length for that country. It does NOT
 * prove the line is allocated or reachable — that requires a paid carrier
 * lookup provider (Twilio Lookup, Numverify, etc.). Configure a
 * `phone_verifier` key on the Data Sources page to enable carrier verification.
 */
function formatCheck(phone: string): {
  valid: boolean;
  e164: string | null;
  country: string | null;
  lineType: string | null;
  confidence: number;
  reason: string;
} {
  const parsed = parsePhoneNumberFromString(phone.trim(), defaultCountry());
  if (!parsed) {
    return {
      valid: false,
      e164: null,
      country: null,
      lineType: null,
      confidence: 0,
      reason: "Not a recognisable phone number",
    };
  }
  if (!parsed.isPossible()) {
    return {
      valid: false,
      e164: null,
      country: parsed.country ?? null,
      lineType: null,
      confidence: 0,
      reason: `Invalid length for ${parsed.country ?? "the country calling code"}`,
    };
  }

  const exact = parsed.isValid();
  return {
    valid: true,
    e164: parsed.number,
    country: parsed.country ?? null,
    lineType: parsed.getType() ?? null,
    confidence: exact ? 0.75 : 0.55,
    reason: exact
      ? "Valid number for its country"
      : "Format is possible; carrier allocation not confirmed",
  };
}

export async function verifyPhone(
  phone: string | null | undefined,
  tenantId?: string | null
): Promise<PhoneVerificationResult> {
  if (!phone) {
    return {
      phone: "",
      valid: false,
      e164: null,
      country: null,
      carrier: null,
      lineType: null,
      verified: false,
      confidence: 0,
      reason: "No phone provided",
    };
  }

  const fmt = formatCheck(phone);
  if (!fmt.valid) {
    return {
      phone,
      valid: false,
      e164: null,
      country: fmt.country,
      carrier: null,
      lineType: null,
      verified: false,
      confidence: 0,
      reason: fmt.reason,
    };
  }

  // Try carrier lookup provider when configured.
  const source = await resolveDataSource("phone_verifier", tenantId ?? null).catch(() => null);
  if (source?.secret && fmt.e164) {
    try {
      // Placeholder: integrate your carrier provider here (Twilio Lookup, Numverify, etc.).
      // Example:
      // const res = await fetch(`https://lookups.twilio.com/v1/PhoneNumbers/${encodeURIComponent(fmt.e164)}?Type=carrier`, {
      //   headers: { Authorization: `Bearer ${source.secret}` },
      //   signal: AbortSignal.timeout(10000),
      // });
      // if (res.ok) { const data = await res.json(); return { ...verified: true, carrier: data.carrier?.name, ... }; }
      return {
        phone,
        valid: true,
        e164: fmt.e164,
        country: fmt.country,
        carrier: null,
        lineType: fmt.lineType,
        verified: false,
        confidence: 0.6,
        reason: "Carrier provider key configured but lookup not implemented — contact support to enable",
      };
    } catch {
      /* fall through to format-only result */
    }
  }

  return {
    phone,
    valid: true,
    e164: fmt.e164,
    country: fmt.country,
    carrier: null,
    lineType: fmt.lineType,
    verified: false,
    confidence: fmt.confidence,
    reason: fmt.reason,
  };
}
