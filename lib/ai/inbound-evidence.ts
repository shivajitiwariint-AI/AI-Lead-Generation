import { prisma } from "@/lib/prisma";
import type { Search } from "@/lib/ai/discovery-strategy";
import type { EvidenceRecord } from "@/lib/ai/evidence-search";

/**
 * First-party inbound enquiries as evidence records. Shared by the evidence
 * review run and Smart Discovery so both treat inbound sources identically.
 * A submission alone never establishes buying intent: the demand language is
 * detected from the enquiry text and the record stays linked to its CRM lead.
 */
export async function loadInboundEvidence(params: {
  tenantId: string;
  sources: string[];
  search: Search;
  overflow?: boolean;
}): Promise<{ records: EvidenceRecord[]; skipped: number }> {
  const { tenantId, sources, search, overflow = false } = params;
  const enabled = sources.includes("inbound") && ["requirement", "inbound", "hybrid"].includes(search.mode);
  const records: EvidenceRecord[] = [];
  let skipped = 0;
  if (!enabled || overflow) return { records, skipped };
  const enquiries = await prisma.lead.findMany({
    where: {
      tenantId,
      discoveryType: "inbound_enquiries",
      dataOrigin: { in: ["webhook", "inbound_enquiry"] },
      verificationStatus: { not: "invalid" },
      status: { notIn: ["lost", "won", "unsubscribed", "do_not_contact"] },
      requirement: { not: null },
    },
    select: {
      id: true,
      company: true,
      requirement: true,
      location: true,
      industry: true,
      createdAt: true,
      deadline: true,
    },
    orderBy: { createdAt: "desc" },
    take: 101,
  });
  for (const lead of enquiries) {
    if (!lead.company?.trim() || !lead.location?.trim() || !lead.requirement?.trim()) {
      skipped++;
      continue;
    }
    const evidence = lead.requirement
      .replace(/\S+@\S+/g, "[email]")
      .replace(/\+?\d[\d ()-]{7,}\d/g, "[phone]")
      .slice(0, 1800);
    records.push({
      id: lead.id,
      existingLead: true,
      row: {
        company: lead.company,
        title: "First-party enquiry",
        evidence,
        industry: lead.industry ?? "",
        location: lead.location,
        kind: "inbound",
        url: "/leads/" + encodeURIComponent(lead.id),
        explicit:
          /\b(need|needs|require|requires|required|request|seeking|looking for|quote|proposal|interested in|want)\b/i.test(
            evidence
          ) &&
          !/\b(not interested|do not|don't|unsubscribe|no longer|no need|no requirement|stop contacting)\b/i.test(
            evidence
          ),
        published: lead.createdAt.toISOString().slice(0, 10),
        deadline: lead.deadline?.toISOString().slice(0, 10),
        attributes: {},
        withdrawn: false,
        authorized: true,
      },
    });
  }
  return { records, skipped };
}
