import { describe, expect, it } from "vitest";
import { decideFollowupDispatch } from "@/lib/followups";

const eligibleLead = {
  exists: true,
  controlMode: "ai",
  status: "qualified",
  email: "lead@example.com",
  dataOrigin: "live_source",
  verificationStatus: "verified",
};

describe("decideFollowupDispatch stop conditions", () => {
  it("drafts for eligible leads", () => {
    expect(decideFollowupDispatch({ lead: eligibleLead, suppressedReason: null, campaign: null })).toEqual({
      action: "draft",
    });
    expect(
      decideFollowupDispatch({
        lead: eligibleLead,
        suppressedReason: null,
        campaign: { exists: true, status: "active" },
      })
    ).toEqual({ action: "draft" });
  });

  it("cancels for missing/manual/terminal/replied leads", () => {
    expect(decideFollowupDispatch({ lead: { exists: false }, suppressedReason: null, campaign: null })).toEqual({
      action: "cancel",
      reason: "lead_not_found",
    });
    expect(
      decideFollowupDispatch({ lead: { ...eligibleLead, controlMode: "manual" }, suppressedReason: null, campaign: null })
    ).toEqual({ action: "cancel", reason: "manual_takeover" });
    expect(
      decideFollowupDispatch({ lead: { ...eligibleLead, status: "won" }, suppressedReason: null, campaign: null })
    ).toEqual({ action: "cancel", reason: "lead_won" });
    expect(
      decideFollowupDispatch({ lead: { ...eligibleLead, status: "replied" }, suppressedReason: null, campaign: null })
    ).toEqual({ action: "cancel", reason: "lead_replied" });
  });

  it("cancels unverified leads instead of drafting outreach", () => {
    expect(
      decideFollowupDispatch({
        lead: { ...eligibleLead, verificationStatus: "unverified" },
        suppressedReason: null,
        campaign: null,
      })
    ).toEqual({ action: "cancel", reason: "unverified_lead" });
    expect(
      decideFollowupDispatch({
        lead: { ...eligibleLead, verificationStatus: "needs_review" },
        suppressedReason: null,
        campaign: null,
      })
    ).toEqual({ action: "cancel", reason: "unverified_lead" });
  });

  it("cancels suppressed/unsubscribed recipients", () => {
    expect(
      decideFollowupDispatch({ lead: eligibleLead, suppressedReason: "hard_bounce_user_unknown", campaign: null })
    ).toEqual({ action: "cancel", reason: "suppressed:hard_bounce_user_unknown" });
    expect(
      decideFollowupDispatch({ lead: eligibleLead, suppressedReason: "unsubscribed via reply", campaign: null })
    ).toEqual({ action: "cancel", reason: "unsubscribed" });
  });

  it("defers while campaign paused, cancels when cancelled/missing", () => {
    expect(
      decideFollowupDispatch({
        lead: eligibleLead,
        suppressedReason: null,
        campaign: { exists: true, status: "paused" },
      })
    ).toEqual({ action: "defer", reason: "campaign_paused" });
    expect(
      decideFollowupDispatch({
        lead: eligibleLead,
        suppressedReason: null,
        campaign: { exists: true, status: "cancelled" },
      })
    ).toEqual({ action: "cancel", reason: "campaign_cancelled" });
    expect(
      decideFollowupDispatch({
        lead: eligibleLead,
        suppressedReason: null,
        campaign: { exists: false },
      })
    ).toEqual({ action: "cancel", reason: "campaign_not_found" });
  });

  it("cancels unverified or emailless leads", () => {
    expect(
      decideFollowupDispatch({
        lead: { ...eligibleLead, dataOrigin: "mock_demo" },
        suppressedReason: null,
        campaign: null,
      })
    ).toEqual({ action: "cancel", reason: "unverified_lead" });
    expect(
      decideFollowupDispatch({
        lead: { ...eligibleLead, email: null },
        suppressedReason: null,
        campaign: null,
      })
    ).toEqual({ action: "cancel", reason: "no_email" });
  });
});
