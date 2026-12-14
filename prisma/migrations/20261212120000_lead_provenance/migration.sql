-- Master Phase 3: explicit lead provenance + verification state.
-- Additive only. Legacy rows default to dataOrigin='unknown' /
-- verificationStatus='unverified' and are backfilled ONLY where existing
-- evidence supports it (LeadSource attribution flags / verified booleans).
-- Records invented by a real LLM have live=false and mock=false in their
-- attribution, so they correctly remain 'unknown' — never reclassified genuine.

ALTER TABLE `Lead` ADD COLUMN `dataOrigin` VARCHAR(30) NOT NULL DEFAULT 'unknown';
ALTER TABLE `Lead` ADD COLUMN `verificationStatus` VARCHAR(30) NOT NULL DEFAULT 'unverified';
CREATE INDEX `Lead_tenantId_dataOrigin_idx` ON `Lead`(`tenantId`, `dataOrigin`);

-- Evidence-backed backfill from LeadSource attribution.
-- Live research discoveries:
UPDATE `Lead` l
JOIN `LeadSource` ls ON ls.leadId = l.id
SET l.dataOrigin = 'live_source'
WHERE ls.sourceType = 'research'
  AND ls.attribution LIKE '%"live":true%';

-- Synthetic/demo research records (mock engine output):
UPDATE `Lead` l
JOIN `LeadSource` ls ON ls.leadId = l.id
SET l.dataOrigin = 'mock_demo'
WHERE ls.sourceType = 'research'
  AND ls.attribution LIKE '%"mock":true%';

-- Social signals converted from official-platform APIs:
UPDATE `Lead` l
JOIN `LeadSource` ls ON ls.leadId = l.id
SET l.dataOrigin = 'live_source'
WHERE ls.sourceType = 'social_signal';

-- Verified contact evidence: first-party/human-confirmed flag, or a
-- verifier-confirmed channel on a genuinely live-sourced record.
UPDATE `Lead`
SET `verificationStatus` = 'verified'
WHERE `verified` = true
   OR (
     `dataOrigin` = 'live_source'
     AND (`emailVerified` = true OR `phoneVerified` = true)
   );
