-- AI provider/model connectivity results, per credential scope.
-- tenantId is "platform" or a company id; a result is never shared across
-- scopes even when the underlying provider row is global.
CREATE TABLE `AITestResult` (
  `id` CHAR(36) NOT NULL,
  `tenantId` CHAR(36) NOT NULL,
  `targetType` VARCHAR(20) NOT NULL,
  `targetId` CHAR(36) NOT NULL,
  `providerId` CHAR(36) NULL,
  `status` VARCHAR(30) NOT NULL,
  `success` BOOLEAN NOT NULL DEFAULT false,
  `httpStatus` INTEGER NULL,
  `error` TEXT NULL,
  `latencyMs` INTEGER NULL,
  `modelKey` VARCHAR(200) NULL,
  `testedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `meta` JSON NULL,
  PRIMARY KEY (`id`),
  UNIQUE INDEX `AITestResult_tenantId_targetType_targetId_key` (`tenantId`, `targetType`, `targetId`),
  INDEX `AITestResult_tenantId_testedAt_idx` (`tenantId`, `testedAt`),
  INDEX `AITestResult_targetId_idx` (`targetId`),
  INDEX `AITestResult_providerId_idx` (`providerId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
