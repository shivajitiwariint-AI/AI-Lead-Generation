-- Subscription programme S2/S3: annual pricing, support level, lifecycle fields.
-- Additive only. Enum extended with EXPIRED/SUSPENDED (existing values unchanged).

ALTER TABLE `Plan` ADD COLUMN `priceAnnual` INTEGER NULL;
ALTER TABLE `Plan` ADD COLUMN `supportLevel` VARCHAR(100) NULL;

ALTER TABLE `Subscription` MODIFY COLUMN `status` ENUM('ACTIVE', 'PAST_DUE', 'CANCELED', 'PAUSED', 'TRIALING', 'EXPIRED', 'SUSPENDED') NOT NULL DEFAULT 'TRIALING';
ALTER TABLE `Subscription` ADD COLUMN `billingCycle` VARCHAR(20) NOT NULL DEFAULT 'monthly';
ALTER TABLE `Subscription` ADD COLUMN `entitlementsOverride` JSON NULL;
