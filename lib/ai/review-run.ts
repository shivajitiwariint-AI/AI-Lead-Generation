import { prisma } from "@/lib/prisma";
import type { Prisma } from "@prisma/client";
import { evidenceInput, planSearch, type Search, type Strategy } from "./discovery-strategy";
import { searchEvidence, type EvidenceRecord } from "./evidence-search";

export async function runReview(
  tenantId: string,
  actorId: string | null,
  profile: Strategy,
  search: Search,
  options: { campaignVersion?: string; scheduled?: boolean } = {},
) {
  const startedAt = new Date();
  const plan = planSearch(profile, search);
  const [sources, existing] = await Promise.all([
    prisma.researchSource.findMany({
      where: { tenantId, sourceType: "discovery_evidence", approved: true },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 101,
      select: { id: true, config: true },
    }),
    prisma.lead.findMany({ where: { tenantId }, select: { company: true, sourceUrl: true }, take: 5001 }),
  ]);
  const overflow = existing.length > 5000;
  const live:EvidenceRecord[]=[];
  const inboundEnabled=plan.sources.includes("inbound") && ["requirement","inbound","hybrid"].includes(search.mode);
  let skipped=0;
  if(inboundEnabled && !overflow) {
    const enquiries=await prisma.lead.findMany({
      where:{tenantId,discoveryType:"inbound_enquiries",dataOrigin:{in:["webhook","inbound_enquiry"]},
        verificationStatus:{not:"invalid"},status:{notIn:["lost","won","unsubscribed","do_not_contact"]},requirement:{not:null}},
      select:{id:true,company:true,requirement:true,location:true,industry:true,createdAt:true,deadline:true},
      orderBy:{createdAt:"desc"},take:101,
    });
    for(const lead of enquiries){
      if(!lead.company?.trim()||!lead.location?.trim()||!lead.requirement?.trim()){skipped++;continue;}
      const evidence=lead.requirement.replace(/\S+@\S+/g,"[email]").replace(/\+?\d[\d ()-]{7,}\d/g,"[phone]").slice(0,1800);
      // Existing enquiries link to their CRM record. A submission alone never establishes buying intent.
      live.push({id:lead.id,existingLead:true,row:{company:lead.company,title:"First-party enquiry",
        evidence,industry:lead.industry??"",location:lead.location,kind:"inbound",url:"/leads/"+encodeURIComponent(lead.id),
        explicit:/\b(need|needs|require|requires|required|request|seeking|looking for|quote|proposal|interested in|want)\b/i.test(evidence)
          && !/\b(not interested|do not|don't|unsubscribe|no longer|no need|no requirement|stop contacting)\b/i.test(evidence),
        published:lead.createdAt.toISOString().slice(0,10),deadline:lead.deadline?.toISOString().slice(0,10),
        attributes:{},withdrawn:false,authorized:true}});
    }
  }
  const result = searchEvidence(
    profile,
    search,
    overflow ? [] : [...live,...sources.map((s) => ({ id: s.id, row: evidenceInput.parse(s.config) }))],
    existing,
  );
  const criteria = {
    search,
    location: search.location,
    trigger: options.scheduled ? "scheduler" : "manual",
    campaignVersion: options.campaignVersion,
    version: profile.version,
    diagnostics: {...result.diagnostics,firstPartyChecked:live.length+skipped,missingIdentityOrLocation:skipped},
  };
  return prisma.researchRun.create({
    data: {
      tenantId,
      discoveryType: "evidence_review",
      createdById: actorId,
      query: plan.queries[0],
      status: overflow ? "failed" : result.status,
      error: overflow
        ? "CRM duplicate review exceeded 5,000 records. No leads were created."
        : result.reason,
      startedAt,
      completedAt: new Date(),
      foundCount: result.diagnostics.candidates,
      criteria: JSON.parse(JSON.stringify(criteria)) as Prisma.InputJsonValue,
      results: JSON.parse(JSON.stringify(result.matches)) as Prisma.InputJsonValue,
    },
  });
}
