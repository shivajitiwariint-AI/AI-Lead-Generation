-- Master Phase 9: follow-up lifecycle linkage.
-- Additive only. Campaign settings/schedule already ride existing JSON columns.

ALTER TABLE `FollowupTask` ADD COLUMN `messageId` CHAR(36) NULL;
ALTER TABLE `FollowupTask` ADD COLUMN `campaignId` CHAR(36) NULL;
ALTER TABLE `FollowupTask` ADD COLUMN `outcome` TEXT NULL;
CREATE INDEX `FollowupTask_campaignId_idx` ON `FollowupTask`(`campaignId`);
CREATE INDEX `FollowupTask_messageId_idx` ON `FollowupTask`(`messageId`);
