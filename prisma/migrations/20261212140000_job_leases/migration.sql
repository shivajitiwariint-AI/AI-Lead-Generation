-- Master Phase 7: queue leases for AutomationJob.
-- Additive only. Pre-existing "running" rows have NULL leases and are
-- treated as stale by the worker's recovery pass on its next drain.

ALTER TABLE `AutomationJob` ADD COLUMN `leaseExpiresAt` DATETIME(3) NULL;
ALTER TABLE `AutomationJob` ADD COLUMN `heartbeatAt` DATETIME(3) NULL;
ALTER TABLE `AutomationJob` ADD COLUMN `startedAt` DATETIME(3) NULL;
ALTER TABLE `AutomationJob` ADD COLUMN `finishedAt` DATETIME(3) NULL;
