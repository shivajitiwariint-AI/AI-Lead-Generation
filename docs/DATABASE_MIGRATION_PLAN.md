# Database plan

No DDL or production seed was run for V2. Existing Industry, IndustryTemplate, ResearchSource, ResearchRun, Campaign, CampaignLead, Lead and LeadSource tables carry the new behavior. Ten industries and no templates were observed before initialization. Code defaults work without a database write.

After separate approval per environment, take a backup, check canonical keys and duplicates, verify transaction and row-lock support on the target TiDB version and use Super Admin → Industry templates → Initialize missing templates. The serializable transaction reuses matching aliases and inserts only absent Discovery v2.N records for the current version. Preserve disabled industries and custom templates. Record before and after counts. Run twice, expecting zero new records on the second call. Inspect existing tenant settings for unchanged values. No production action is authorized by this document.

Run the lock, rollback, approval concurrency and high-volume checks in a dedicated test database first. In-memory tests verify the algorithm only. Review composite indexes, unique version/evidence identifiers and retention before scaling. No migration is necessary to preserve existing settings.
