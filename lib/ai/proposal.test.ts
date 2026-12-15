import { describe, expect, it } from "vitest";
import { resolveBusinessContext } from "@/lib/business-context";
import { prepareProposal } from "@/lib/ai/proposal";

const context = resolveBusinessContext({
  company: {
    industry: "softwareit",
    description: "Implementation partner",
    products: [
      { name: "ERP Suite", description: "Manufacturing ERP", keywords: ["ERP"], features: ["Inventory", "Production planning"] },
      { name: "CRM Suite", description: "Sales CRM", keywords: ["CRM"], features: ["Pipeline"] },
    ],
    services: [{ name: "Consulting", keywords: ["advisory"] }],
    properties: [
      { key: "MSME registration", value: "UDYAM-XX-00" },
      { key: "currencies", value: "INR, USD" },
    ],
  },
});

const opportunity = {
  buyer: "Northstar Precision Works Pvt Ltd",
  title: "ERP implementation and inventory management",
  requirement: "Northstar invites proposals for ERP implementation with inventory management.",
  sourceUrl: "https://northstar.acme-requirements.com/rfp/1",
  location: "Noida",
  deadline: "2026-12-31",
  eligibility: "MSME registered bidders",
  contactChannel: "procurement@northstar.example",
};

describe("proposal preparation", () => {
  it("uses only approved catalogue capabilities that match the requirement", () => {
    const draft = prepareProposal(opportunity, context);
    expect(draft.capabilities.map((item) => item.name)).toEqual(["ERP Suite"]);
    expect(draft.capabilities[0].evidence).toMatch(/Manufacturing ERP/);
    expect(draft.capabilities[0].evidence).toMatch(/matched on/);
    expect(draft.solution).toMatch(/ERP Suite/);
    expect(draft.solution).not.toMatch(/CRM Suite/);
    expect(draft.scope).toEqual(expect.arrayContaining(["ERP Suite", "Inventory", "Production planning"]));
    expect(draft.deliverables).toEqual(expect.arrayContaining(["Inventory", "Production planning"]));
    expect(draft.timeline.join(" ")).toMatch(/Closing|closing date: 2026-12-31/);
    expect(draft.budgetAssumptions.join(" ")).toMatch(/Budget unknown|no price is quoted/i);
    expect(draft.risks.join(" ")).toMatch(/Eligibility not established/);
  });

  it("keeps source facts, declared facts and unestablished facts separate", () => {
    const draft = prepareProposal(opportunity, context);
    expect(draft.requirementSummary).toMatch(/Buyer: Northstar/);
    expect(draft.requirementSummary).toMatch(/Closing: 2026-12-31/);
    expect(draft.requirementSummary).toMatch(/Source: https:\/\/northstar/);
    expect(draft.eligibility.fromSource).toEqual(["MSME registered bidders"]);
    expect(draft.eligibility.declared[0]).toMatch(/declared by your company, not verified/);
    expect(draft.eligibility.notEstablished).toEqual(
      expect.arrayContaining(["financial turnover", "certifications", "company registration details"])
    );
    expect(draft.questions).not.toEqual(expect.arrayContaining(["What is the official closing date and time zone?"]));
    expect(draft.questions).toContain("What is the approved or estimated budget?");
    expect(draft.nextAction).toMatch(/procurement@northstar\.example/);
    expect(draft.disclaimer).toMatch(/Human approval/);
  });

  it("never invents a capability when the catalogue does not match", () => {
    const draft = prepareProposal(
      { ...opportunity, title: "Bridge construction", requirement: "Bridge construction works", product: undefined },
      context
    );
    expect(draft.capabilities).toEqual([]);
    expect(draft.solution).toMatch(/Do not claim experience/);
    expect(draft.scope).toEqual([]);
  });

  it("flags missing opportunity details as questions", () => {
    const draft = prepareProposal(
      {
        buyer: "Anonymous",
        title: "Software requirement",
        requirement: "Software requirement",
        sourceUrl: "https://buyer.acme-requirements.com/x",
      },
      context
    );
    expect(draft.questions).toEqual(
      expect.arrayContaining([
        "What is the approved or estimated budget?",
        "What is the official closing date and time zone?",
        "What mandatory eligibility, EMD or registration requirements apply?",
        "What is the permitted submission or communication channel?",
      ])
    );
    expect(draft.nextAction).toMatch(/no permitted contact channel/);
  });
});
