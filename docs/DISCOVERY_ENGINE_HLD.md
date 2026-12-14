# Discovery engine design

The Research page offers two paths. Reviewed evidence requires owner approval, runs locally and creates shortlists. A second owner action admits an individual result to the CRM. Live discovery uses approved official API adapters and existing quotas. An approved free-only profile blocks unknown-cost live searches. No tender or social site is crawled.

The optional country schedule runs the same reviewed search against existing evidence, subject to workspace settings and the existing workflow dispatcher. It defaults off and cannot accept an organization. The existing sales workflow and campaign delivery controls remain separate. A draft association grants no consent.

Components include the industry editor, DiscoveryWorkbench, company catalogue, tenant API guard, deterministic strategy and evidence search, run history, job worker and audit records. Approved strategies and evidence use existing ResearchSource JSON records. [Implementation details](DISCOVERY_ENGINE_LLD.md) and [source capability](SOURCE_CAPABILITY_REPORT.md).
