import { describe, expect, it } from "vitest";
import {
  automationOutreachWhere,
  deriveResearchVerification,
  isAutomationOutreachEligible,
  isMockOrigin,
  originForResearch,
  outreachBlockMessage,
  outreachBlockReason,
  syntheticDiscoveryAllowed,
} from "@/lib/lead-provenance";

describe("automation outreach eligibility (provenance gate)", () => {
  it("allows genuinely sourced origins only when the contact is verified", () => {
    for (const dataOrigin of ["live_source", "manual", "csv_import", "inbound_enquiry", "webhook"]) {
      expect(isAutomationOutreachEligible({ dataOrigin, verificationStatus: "unverified" })).toBe(false);
      expect(isAutomationOutreachEligible({ dataOrigin, verificationStatus: "verified" })).toBe(true);
    }
  });

  it("excludes mock/demo leads from automated outreach even when 'verified' shaped", () => {
    expect(isAutomationOutreachEligible({ dataOrigin: "mock_demo", verificationStatus: "unverified" })).toBe(false);
    expect(isAutomationOutreachEligible({ dataOrigin: "mock_demo", verificationStatus: "verified" })).toBe(false);
    expect(isMockOrigin("mock_demo")).toBe(true);
    expect(isMockOrigin("live_source")).toBe(false);
  });

  it("excludes unknown-origin legacy leads until provenance is established", () => {
    expect(isAutomationOutreachEligible({ dataOrigin: "unknown", verificationStatus: "verified" })).toBe(false);
    expect(isAutomationOutreachEligible({ dataOrigin: null, verificationStatus: null })).toBe(false);
    expect(isAutomationOutreachEligible({})).toBe(false);
  });

  it("excludes unverified, invalid and needs-review records for otherwise genuine origins", () => {
    for (const verificationStatus of ["unverified", "invalid", "needs_review"]) {
      expect(isAutomationOutreachEligible({ dataOrigin: "live_source", verificationStatus })).toBe(false);
      expect(isAutomationOutreachEligible({ dataOrigin: "manual", verificationStatus })).toBe(false);
    }
  });

  it("prisma fragment mirrors the same exclusions", () => {
    expect(automationOutreachWhere).toEqual({
      dataOrigin: { notIn: ["mock_demo", "unknown"] },
      verificationStatus: { notIn: ["unverified", "invalid", "needs_review"] },
    });
  });
});

describe("outreach block reasons (delivery-time rule)", () => {
  it("blocks unverified leads and allows verified ones", () => {
    expect(
      outreachBlockReason({ dataOrigin: "live_source", verificationStatus: "unverified" })
    ).toBe("unverified");
    expect(
      outreachBlockReason({ dataOrigin: "live_source", verificationStatus: "verified" })
    ).toBeNull();
  });

  it("always blocks opt-outs, suppression and withdrawn consent first", () => {
    expect(
      outreachBlockReason({ dataOrigin: "live_source", verificationStatus: "verified", status: "unsubscribed" })
    ).toBe("opted_out");
    expect(
      outreachBlockReason(
        { dataOrigin: "live_source", verificationStatus: "verified" },
        { consentDenied: true }
      )
    ).toBe("consent_withdrawn");
    expect(
      outreachBlockReason(
        { dataOrigin: "live_source", verificationStatus: "verified" },
        { suppressed: true }
      )
    ).toBe("suppressed");
    // An opt-out wins even over a suppression flag.
    expect(
      outreachBlockReason(
        { dataOrigin: "live_source", verificationStatus: "verified", status: "unsubscribed" },
        { suppressed: true }
      )
    ).toBe("suppressed");
  });

  it("does not block when there is no linked lead", () => {
    expect(outreachBlockReason(null)).toBeNull();
  });

  it("provides a clear message for every reason", () => {
    for (const reason of ["suppressed", "opted_out", "consent_withdrawn", "unverified"] as const) {
      expect(outreachBlockMessage(reason)).toMatch(/blocked|verify/i);
    }
  });
});

describe("synthetic discovery gate (fail-closed)", () => {
  const on = { ALLOW_SYNTHETIC_DISCOVERY: "true" };
  const off = { ALLOW_SYNTHETIC_DISCOVERY: "false" };

  it("denies by default (no opt-ins)", () => {
    expect(syntheticDiscoveryAllowed({}, {})).toBe(false);
    expect(syntheticDiscoveryAllowed(undefined, {})).toBe(false);
  });

  it("requires the per-run opt-in", () => {
    expect(syntheticDiscoveryAllowed({}, on)).toBe(false);
    expect(syntheticDiscoveryAllowed({ syntheticDemo: false }, on)).toBe(false);
  });

  it("requires the platform env switch", () => {
    expect(syntheticDiscoveryAllowed({ syntheticDemo: true }, off)).toBe(false);
    expect(syntheticDiscoveryAllowed({ syntheticDemo: true }, {})).toBe(false);
  });

  it("allows only with both opt-ins", () => {
    expect(syntheticDiscoveryAllowed({ syntheticDemo: true }, on)).toBe(true);
    expect(syntheticDiscoveryAllowed({ syntheticDemo: true }, { ALLOW_SYNTHETIC_DISCOVERY: " True " })).toBe(true);
  });
});

describe("research provenance derivation", () => {
  it("classifies live discoveries vs synthetic ones", () => {
    expect(originForResearch(true, false)).toBe("live_source");
    expect(originForResearch(false, true)).toBe("mock_demo");
    expect(originForResearch(false, false)).toBe("mock_demo");
  });

  it("does not mark API-returned leads verified without a verifier pass", () => {
    expect(
      deriveResearchVerification({ usedLive: true, synthetic: false, emailVerified: false, phoneVerified: false })
    ).toBe("unverified");
  });

  it("marks verified only for live records with a confirmed contact channel", () => {
    expect(
      deriveResearchVerification({ usedLive: true, synthetic: false, emailVerified: true, phoneVerified: false })
    ).toBe("verified");
    expect(
      deriveResearchVerification({ usedLive: true, synthetic: false, emailVerified: false, phoneVerified: true })
    ).toBe("verified");
    // Synthetic records are never 'verified' production leads.
    expect(
      deriveResearchVerification({ usedLive: false, synthetic: true, emailVerified: true, phoneVerified: true })
    ).toBe("unverified");
  });
});
