-- Missing schema objects found by comparing prisma/schema.prisma with the
-- migration history: four tables and Tenant.aiEnabled were applied to the
-- live database outside the migration history.
--
-- Idempotent on purpose:
--  - CREATE TABLE IF NOT EXISTS works on a fresh database and on the existing
--    one (where these tables already exist).
--  - The column is added only when information_schema says it is missing, so a
--    fresh database and the existing database both converge safely.
--
-- OWNER APPROVAL REQUIRED before `prisma migrate deploy` on production.
-- Backup/rollback: see docs/INDEPENDENT_REVIEW_REMEDIATION_REPORT.md.

CREATE TABLE IF NOT EXISTS `AISettings` (
  `id` VARCHAR(20) NOT NULL DEFAULT 'global',
  `aiEnabled` BOOLEAN NOT NULL DEFAULT true,
  `updatedBy` CHAR(36) NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `PublicDoc` (
  `id` CHAR(36) NOT NULL,
  `title` VARCHAR(200) NOT NULL,
  `keywords` JSON NULL,
  `content` TEXT NOT NULL,
  `enabled` BOOLEAN NOT NULL DEFAULT true,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`),
  INDEX `PublicDoc_enabled_updatedAt_idx` (`enabled`, `updatedAt`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `AITenantModel` (
  `id` CHAR(36) NOT NULL,
  `tenantId` CHAR(36) NOT NULL,
  `modelId` CHAR(36) NOT NULL,
  `enabled` BOOLEAN NOT NULL DEFAULT true,
  `updatedAt` DATETIME(3) NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE INDEX `AITenantModel_tenantId_modelId_key` (`tenantId`, `modelId`),
  INDEX `AITenantModel_tenantId_idx` (`tenantId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `SmtpConfig` (
  `id` CHAR(36) NOT NULL,
  `tenantId` CHAR(36) NOT NULL,
  `host` VARCHAR(255) NOT NULL,
  `port` INTEGER NOT NULL DEFAULT 587,
  `secure` BOOLEAN NOT NULL DEFAULT false,
  `username` VARCHAR(255) NOT NULL,
  `passwordEncrypted` TEXT NOT NULL,
  `fromEmail` VARCHAR(255) NOT NULL,
  `fromName` VARCHAR(200) NULL,
  `enabled` BOOLEAN NOT NULL DEFAULT true,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE INDEX `SmtpConfig_tenantId_key` (`tenantId`),
  INDEX `SmtpConfig_tenantId_idx` (`tenantId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

SET @ai_enabled_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'Tenant' AND COLUMN_NAME = 'aiEnabled'
);
SET @ai_enabled_ddl := IF(
  @ai_enabled_exists = 0,
  'ALTER TABLE `Tenant` ADD COLUMN `aiEnabled` BOOLEAN NOT NULL DEFAULT true',
  'SELECT 1'
);
PREPARE ai_enabled_stmt FROM @ai_enabled_ddl;
EXECUTE ai_enabled_stmt;
DEALLOCATE PREPARE ai_enabled_stmt;
