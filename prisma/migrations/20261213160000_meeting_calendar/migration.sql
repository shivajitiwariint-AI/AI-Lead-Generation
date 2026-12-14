-- Master Phase 12: meeting and calendar integration (additive).
ALTER TABLE `Meeting`
  ADD COLUMN `timezone` VARCHAR(50) NOT NULL DEFAULT 'UTC',
  ADD COLUMN `location` VARCHAR(300) NULL,
  ADD COLUMN `meetingUrl` VARCHAR(500) NULL,
  ADD COLUMN `outcome` VARCHAR(300) NULL,
  ADD COLUMN `cancelReason` VARCHAR(300) NULL,
  ADD COLUMN `reminderSentAt` DATETIME(3) NULL;

CREATE INDEX `Meeting_tenantId_status_startsAt_idx` ON `Meeting`(`tenantId`, `status`, `startsAt`);
CREATE INDEX `Meeting_tenantId_status_reminderSentAt_idx` ON `Meeting`(`tenantId`, `status`, `reminderSentAt`);
