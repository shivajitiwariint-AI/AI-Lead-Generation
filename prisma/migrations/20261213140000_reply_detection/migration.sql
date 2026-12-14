-- Master Phase 10: reply detection prerequisites.
-- Suppression is tenant-scoped: the same contact email may be suppressed by
-- one workspace without suppressing it for another. The old global unique
-- index also caused cross-tenant collisions (and the app's composite upsert
-- never matched a real index).
DROP INDEX `SuppressionEntry_contactHash_key` ON `SuppressionEntry`;
CREATE UNIQUE INDEX `SuppressionEntry_tenantId_contactHash_key` ON `SuppressionEntry`(`tenantId`, `contactHash`);

-- Inbound reply inbox queries filter by tenant + direction.
CREATE INDEX `Message_tenantId_direction_idx` ON `Message`(`tenantId`, `direction`);
