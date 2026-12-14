-- Data source connectivity status + per-tenant API usage metering.
-- Additive: a saved key is not "connected" until a real provider test proves
-- it, and external provider calls are counted per company and globally.

ALTER TABLE `DataSourceCredential`
  ADD COLUMN `lastTestStatus` VARCHAR(30) NULL,
  ADD COLUMN `lastTestAt` DATETIME(3) NULL,
  ADD COLUMN `lastSuccessAt` DATETIME(3) NULL,
  ADD COLUMN `lastTestResult` JSON NULL;

CREATE INDEX `DataSourceCredential_lastTestStatus_idx` ON `DataSourceCredential`(`lastTestStatus`);

CREATE TABLE `DataSourceUsage` (
  `id` CHAR(36) NOT NULL,
  `tenantId` CHAR(36) NOT NULL,
  `providerKey` VARCHAR(50) NOT NULL,
  `day` VARCHAR(10) NOT NULL,
  `calls` INTEGER NOT NULL DEFAULT 0,
  `lastCallAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE INDEX `DataSourceUsage_tenantId_providerKey_day_key` (`tenantId`, `providerKey`, `day`),
  INDEX `DataSourceUsage_providerKey_day_idx` (`providerKey`, `day`),
  INDEX `DataSourceUsage_tenantId_day_idx` (`tenantId`, `day`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
