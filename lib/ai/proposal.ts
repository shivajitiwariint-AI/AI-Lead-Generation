import type { BusinessContext } from "@/lib/business-context";
import { normalize } from "@/lib/ai/discovery-strategy";

/**
 * Proposal preparation from approved company data and one reviewed
 * opportunity. It is deterministic and source-grounded: capabilities come
 * only from the tenant's catalogue, eligibility only from the opportunity or
 * tenant-declared properties (labelled "declared"), and nothing is submitted,
 * sent or certified.
 */

export type ProposalInput = {
  buyer: string;
  title: string;
  requirement: string;
  sourceUrl: string;
  product?: string;
  location?: string;
  deadline?: string;
  budget?: string;
  eligibility?: string;
  contactChannel?: string;
  matchedReasons?: string[];
  missing?: string[];
};

export type ProposalDraft = {
  requirementSummary: string;
  capabilities: Array<{ name: string; evidence: string }>;
  solution: string;
  scope: string[];
  deliverables: string[];
  timeline: string[];
  budgetAssumptions: string[];
  eligibility: { fromSource: string[]; declared: string[]; notEstablished: string[] };
  questions: string[];
  risks: string[];
  nextAction: string;
  disclaimer: string;
};

const includes = (haystack: string, needle: string) =>
  !!normalize(needle) && (" " + normalize(haystack) + " ").includes(" " + normalize(needle) + " ");

export function prepareProposal(input: ProposalInput, context: BusinessContext): ProposalDraft {
  const text = [input.title, input.requirement, input.product ?? ""].join(" ");
  const catalogue = [...context.products, ...context.services].filter((item) => item.active);
  const matched = catalogue
    .map((item) => {
      const hints = [item.name, ...item.keywords, ...item.features];
      const hits = hints.filter((hint) => includes(text, hint));
      return { item, hits };
    })
    .filter(({ hits }) => hits.length > 0)
    .sort((a, b) => b.hits.length - a.hits.length)
    .slice(0, 4);

  const summaryParts = [
    input.buyer ? `Buyer: ${input.buyer}` : null,
    input.location ? `Location: ${input.location}` : null,
    input.deadline ? `Closing: ${input.deadline}` : null,
    input.budget ? `Budget: ${input.budget}` : null,
    input.title ? `Requirement: ${input.title}` : null,
    input.requirement ? `Source summary: ${input.requirement.slice(0, 500)}` : null,
    `Source: ${input.sourceUrl}`,
  ].filter(Boolean);

  const solution = matched.length
    ? [
        `Proposed around ${matched.map(({ item }) => item.name).join(", ")} from your approved catalogue.`,
        ...matched
          .map(({ item }) => item.description)
          .filter(Boolean)
          .slice(0, 2),
      ].join(" ")
    : "No capability in your approved catalogue matches this requirement yet. Do not claim experience; decide manually whether to pursue it.";

  const scope = Array.from(
    new Set(matched.flatMap(({ item }) => [item.name, ...item.features]).slice(0, 12))
  );

  const eligibilityKeys = /turnover|certification|registration|experience|gst|pan|msme|iso|license|licence/i;
  const declaredPairs = context.properties.filter((property) => eligibilityKeys.test(property.key));
  const declared = declaredPairs.map(
    (property) => `${property.key}: ${property.value} (declared by your company, not verified)`
  );
  const fromSource = input.eligibility ? [input.eligibility] : [];
  const notEstablished = [
    "financial turnover",
    "certifications",
    "company registration details",
    "past performance references",
  ].filter(
    (item) => !declaredPairs.some((property) => property.key.toLowerCase().includes(item.split(" ")[0]))
  );

  const questions = [
    !input.budget ? "What is the approved or estimated budget?" : null,
    !input.deadline ? "What is the official closing date and time zone?" : null,
    !input.eligibility ? "What mandatory eligibility, EMD or registration requirements apply?" : null,
    !input.contactChannel ? "What is the permitted submission or communication channel?" : null,
    "Which integrations, data sources or existing systems must the solution use?",
    "Who is the decision maker and what evaluation criteria apply?",
  ].filter((question): question is string => !!question);

  const deliverables = Array.from(
    new Set(
      matched.flatMap(({ item }) => (item.features.length ? item.features : [item.name])).slice(0, 8)
    )
  );
  const timeline = [
    input.deadline
      ? `Buyer closing date: ${input.deadline} (confirm time zone and submission steps on the source).`
      : "Closing date unknown - confirm before committing to any schedule.",
    "Discovery and confirmation of scope: timeline to be agreed with the buyer after qualification.",
  ];
  const budgetAssumptions = [
    input.budget ? `Published budget: ${input.budget}.` : "Budget unknown - do not quote a price before scoping.",
    "Commercial terms, taxes and payment schedule to be confirmed; no price is quoted in this draft.",
  ];
  const risks = [
    ...(input.missing ?? []).map((field) => `Missing information: ${field} - verify before committing.`),
    ...(notEstablished.length
      ? [`Eligibility not established: ${notEstablished.join(", ")}.`]
      : []),
    ...(matched.length ? [] : ["No approved catalogue capability matches yet - pursue only after a manual capability review."]),
  ];

  return {
    requirementSummary: summaryParts.join("\n"),
    capabilities: matched.map(({ item, hits }) => ({
      name: item.name,
      evidence: `${item.description ?? "Catalogue entry"} (matched on ${hits.slice(0, 3).join(", ")})`,
    })),
    solution,
    scope,
    deliverables,
    timeline,
    budgetAssumptions,
    eligibility: { fromSource, declared, notEstablished },
    questions,
    risks,
    nextAction: input.contactChannel
      ? `Review the source, then use the recorded permitted channel: ${input.contactChannel}.`
      : "Verify the source and eligibility first; no permitted contact channel is recorded yet.",
    disclaimer:
      "Draft prepared from approved company data and the retrieved source. No qualification, portfolio or eligibility is invented. Human approval is required before any external communication, bid or submission.",
  };
}
