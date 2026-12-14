-- Master Phase 11: CRM and revenue management (additive).
-- Deal facts stay on the Lead (one opportunity per lead), with explicit
-- payment state and an audit-friendly closed date. No data is rewritten.

ALTER TABLE `Lead`
  ADD COLUMN `dealValue` DECIMAL(12, 2) NULL,
  ADD COLUMN `dealCurrency` VARCHAR(10) NOT NULL DEFAULT 'INR',
  ADD COLUMN `expectedCloseDate` DATETIME(3) NULL,
  ADD COLUMN `closedAt` DATETIME(3) NULL,
  ADD COLUMN `paymentStatus` VARCHAR(20) NOT NULL DEFAULT 'unpaid',
  ADD COLUMN `lostReason` VARCHAR(300) NULL;

CREATE INDEX `Lead_tenantId_paymentStatus_idx` ON `Lead`(`tenantId`, `paymentStatus`);
CREATE INDEX `Lead_tenantId_closedAt_idx` ON `Lead`(`tenantId`, `closedAt`);

-- Human to-do/reminder tasks. Automated email sequences remain FollowupTask.
CREATE TABLE `LeadTask` (
  `id` CHAR(36) NOT NULL,
  `tenantId` CHAR(36) NOT NULL,
  `leadId` CHAR(36) NOT NULL,
  `title` VARCHAR(300) NOT NULL,
  `notes` TEXT NULL,
  `dueAt` DATETIME(3) NULL,
  `priority` VARCHAR(20) NOT NULL DEFAULT 'normal',
  `status` VARCHAR(20) NOT NULL DEFAULT 'open',
  `assignedTo` CHAR(36) NULL,
  `createdBy` CHAR(36) NULL,
  `completedAt` DATETIME(3) NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`),
  INDEX `LeadTask_tenantId_idx` (`tenantId`),
  INDEX `LeadTask_leadId_idx` (`leadId`),
  INDEX `LeadTask_tenantId_status_dueAt_idx` (`tenantId`, `status`, `dueAt`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
