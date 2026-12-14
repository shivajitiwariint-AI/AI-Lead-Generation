-- Standalone reusable ICP profiles + product associations (additive).
-- Complements the existing per-product ICP signals; nothing is removed.

CREATE TABLE `IdealCustomerProfile` (
  `id` CHAR(36) NOT NULL,
  `tenantId` CHAR(36) NOT NULL,
  `name` VARCHAR(150) NOT NULL,
  `description` TEXT NULL,
  `sellerIndustry` VARCHAR(100) NULL,
  `targetIndustries` JSON NOT NULL,
  `subIndustries` JSON NULL,
  `businessModel` VARCHAR(50) NULL,
  `companySize` VARCHAR(50) NULL,
  `locations` JSON NULL,
  `problems` JSON NULL,
  `requirements` JSON NULL,
  `intentSignals` JSON NULL,
  `positiveKeywords` JSON NULL,
  `negativeKeywords` JSON NULL,
  `excludedIndustries` JSON NULL,
  `sources` JSON NULL,
  `minEvidence` INTEGER NOT NULL DEFAULT 0,
  `qualification` JSON NULL,
  `scoreThreshold` INTEGER NOT NULL DEFAULT 40,
  `contactEligibility` JSON NULL,
  `status` VARCHAR(20) NOT NULL DEFAULT 'draft',
  `version` INTEGER NOT NULL DEFAULT 1,
  `createdBy` CHAR(36) NULL,
  `approvedBy` CHAR(36) NULL,
  `approvedAt` DATETIME(3) NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE INDEX `IdealCustomerProfile_tenantId_name_key` (`tenantId`, `name`),
  INDEX `IdealCustomerProfile_tenantId_status_idx` (`tenantId`, `status`),
  INDEX `IdealCustomerProfile_tenantId_updatedAt_idx` (`tenantId`, `updatedAt`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `ICPProduct` (
  `id` CHAR(36) NOT NULL,
  `tenantId` CHAR(36) NOT NULL,
  `icpId` CHAR(36) NOT NULL,
  `productName` VARCHAR(200) NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE INDEX `ICPProduct_icpId_productName_key` (`icpId`, `productName`),
  INDEX `ICPProduct_tenantId_idx` (`tenantId`),
  INDEX `ICPProduct_productName_idx` (`productName`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
