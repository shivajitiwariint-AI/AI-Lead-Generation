# Multi-industry architecture

Registration, Company Profile, Research and the platform company detail view share lib/industry.ts. Registered keys have no punctuation. Legacy names resolve at read time. Unknown extension keys remain separate. No tenant ID or domain is used to pick a strategy.

Platform defaults → enabled industry version → owner-approved company snapshot → selected active catalogue offers and customer profiles → scoped draft campaign and search filters. Permissions and allowed sources can only narrow. Admin edits create a new version. A previously approved snapshot retains its weights and signals. New restrictions on sources, modes and enabled state apply before a new run.

Research and CRM writes use the authenticated tenant, existing permissions, subscription checks and lead capacity. The browser echoes the workspace and version to detect stale tabs. The server scopes all lookups independently. The owner decides which products and business criteria are eligible. Platform administrators manage shared templates. Historical profiles are append-only. [Template details](INDUSTRY_TEMPLATE_SPECIFICATION.md) and [tests](DISCOVERY_TEST_REPORT.md).
