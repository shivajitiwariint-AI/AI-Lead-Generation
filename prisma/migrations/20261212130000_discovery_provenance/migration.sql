-- Master Phase 5: discovery provenance fields.
-- Additive only. Backfill uses existing evidence only (dataOrigin set in
-- the previous migration, LeadSource attribution JSON). Budgets/deadlines
-- stay NULL unless a live source explicitly carried them at creation time.

ALTER TABLE `Lead` ADD COLUMN `discoveryType` VARCHAR(30) NOT NULL DEFAULT 'unknown';
ALTER TABLE `Lead` ADD COLUMN `sourceProvider` VARCHAR(100) NULL;
ALTER TABLE `Lead` ADD COLUMN `sourceUrl` VARCHAR(500) NULL;
ALTER TABLE `Lead` ADD COLUMN `sourcePublishedAt` DATETIME(3) NULL;
ALTER TABLE `Lead` ADD COLUMN `deadline` DATETIME(3) NULL;
ALTER TABLE `Lead` ADD COLUMN `budget` VARCHAR(100) NULL;
ALTER TABLE `Lead` ADD COLUMN `observedRequirement` TEXT NULL;
ALTER TABLE `Lead` ADD COLUMN `inferredRequirement` TEXT NULL;
ALTER TABLE `Lead` ADD COLUMN `evidence` TEXT NULL;
ALTER TABLE `Lead` ADD COLUMN `recommendedProduct` VARCHAR(200) NULL;
ALTER TABLE `Lead` ADD COLUMN `confidenceScore` INTEGER NULL;
ALTER TABLE `Lead` ADD COLUMN `lastVerifiedAt` DATETIME(3) NULL;
CREATE INDEX `Lead_tenantId_discoveryType_idx` ON `Lead`(`tenantId`, `discoveryType`);

ALTER TABLE `ResearchRun` ADD COLUMN `discoveryType` VARCHAR(30) NOT NULL DEFAULT 'potential_businesses';

-- Evidence-backed backfill from Phase 3 dataOrigin:
UPDATE `Lead` SET `discoveryType` = 'manual_imported'
  WHERE `dataOrigin` IN ('manual', 'csv_import');
UPDATE `Lead` SET `discoveryType` = 'inbound_enquiries'
  WHERE `dataOrigin` IN ('inbound_enquiry', 'webhook');
UPDATE `Lead` SET `discoveryType` = 'potential_businesses'
  WHERE `dataOrigin` IN ('live_source', 'mock_demo');

UPDATE `Lead` SET `lastVerifiedAt` = `updatedAt`
  WHERE `verificationStatus` = 'verified';

-- Source provider/URL from stored research attribution JSON:
UPDATE `Lead` l
JOIN `LeadSource` ls ON ls.leadId = l.id
SET l.sourceProvider = JSON_UNQUOTE(JSON_EXTRACT(ls.attribution, '$.sourcePlatform')),
    l.sourceUrl = JSON_UNQUOTE(JSON_EXTRACT(ls.attribution, '$.sourceUrl'))
WHERE ls.sourceType = 'research'
  AND ls.attribution IS NOT NULL
  AND JSON_EXTRACT(ls.attribution, '$.sourcePlatform') IS NOT NULL;
