-- Plan management for the public pricing page + super-admin payment records.

-- 1. Plan: display + ordering controls used by the landing page and admin UI.
ALTER TABLE `Plan`
  ADD COLUMN `slug` VARCHAR(100) NULL,
  ADD COLUMN `currency` VARCHAR(10) NOT NULL DEFAULT 'INR',
  ADD COLUMN `ctaLabel` VARCHAR(60) NULL,
  ADD COLUMN `active` BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN `featured` BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN `sortOrder` INT NOT NULL DEFAULT 0;

CREATE UNIQUE INDEX `Plan_slug_key` ON `Plan`(`slug`);
CREATE INDEX `Plan_active_sortOrder_idx` ON `Plan`(`active`, `sortOrder`);

-- 2. Align the originally seeded plans with the public pricing page so the
--    landing page keeps its current content once it starts reading from the DB.
UPDATE `Plan` SET
  `slug`='starter',
  `priceMonthly`=1499,
  `description`='For small teams.',
  `ctaLabel`='Create a workspace',
  `sortOrder`=1,
  `active`=true
WHERE `name`='Starter';

UPDATE `Plan` SET
  `name`='Professional',
  `slug`='professional',
  `priceMonthly`=4999,
  `description`='For growing businesses.',
  `ctaLabel`='Create a workspace',
  `sortOrder`=2,
  `active`=true,
  `featured`=true
WHERE `name`='Growth';

UPDATE `Plan` SET
  `slug`='enterprise',
  `priceMonthly`=NULL,
  `description`='For larger teams and agencies.',
  `ctaLabel`='Create a workspace',
  `sortOrder`=3,
  `active`=true
WHERE `name`='Enterprise';

-- 3. Ensure every public plan exists, even on databases that were never seeded.
INSERT INTO `Plan` (`id`,`name`,`slug`,`description`,`limits`,`features`,`priceMonthly`,`currency`,`ctaLabel`,`active`,`featured`,`sortOrder`,`createdAt`,`updatedAt`)
SELECT UUID(), 'Free', 'free', 'Get started and explore.',
       JSON_OBJECT('maxLeads',50,'maxUsers',2,'maxCampaigns',1),
       JSON_ARRAY('Lead capture and scoring','Website AI chatbot','Manual email review','One workspace'),
       0, 'INR', 'Start free', true, false, 0, NOW(3), NOW(3)
FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM `Plan` WHERE `slug`='free');

INSERT INTO `Plan` (`id`,`name`,`slug`,`description`,`limits`,`features`,`priceMonthly`,`currency`,`ctaLabel`,`active`,`featured`,`sortOrder`,`createdAt`,`updatedAt`)
SELECT UUID(), 'Starter', 'starter', 'For small teams.',
       JSON_OBJECT('maxLeads',500,'maxUsers',5,'maxCampaigns',3),
       JSON_ARRAY('Up to 500 leads','Automated outreach','Human approval workflow','Three workspaces'),
       1499, 'INR', 'Create a workspace', true, false, 1, NOW(3), NOW(3)
FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM `Plan` WHERE `slug`='starter');

INSERT INTO `Plan` (`id`,`name`,`slug`,`description`,`limits`,`features`,`priceMonthly`,`currency`,`ctaLabel`,`active`,`featured`,`sortOrder`,`createdAt`,`updatedAt`)
SELECT UUID(), 'Professional', 'professional', 'For growing businesses.',
       JSON_OBJECT('maxLeads',1000,'maxUsers',25,'maxCampaigns',20),
       JSON_ARRAY('Manage up to 1,000 leads per workspace','Multi-channel outreach','Advanced AI scoring','Team and role management'),
       4999, 'INR', 'Create a workspace', true, true, 2, NOW(3), NOW(3)
FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM `Plan` WHERE `slug`='professional');

INSERT INTO `Plan` (`id`,`name`,`slug`,`description`,`limits`,`features`,`priceMonthly`,`currency`,`ctaLabel`,`active`,`featured`,`sortOrder`,`createdAt`,`updatedAt`)
SELECT UUID(), 'Enterprise', 'enterprise', 'For larger teams and agencies.',
       JSON_OBJECT('maxLeads',-1,'maxUsers',-1,'maxCampaigns',-1),
       JSON_ARRAY('Unlimited leads','Dedicated AI agents','Custom integrations','Priority support'),
       NULL, 'INR', 'Create a workspace', true, false, 3, NOW(3), NOW(3)
FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM `Plan` WHERE `slug`='enterprise');

-- 4. Payment records managed by the super admin.
CREATE TABLE `Payment` (
  `id` CHAR(36) NOT NULL,
  `tenantId` CHAR(36) NULL,
  `planId` CHAR(36) NULL,
  `subscriptionId` CHAR(36) NULL,
  `amount` INT NOT NULL,
  `currency` VARCHAR(10) NOT NULL DEFAULT 'INR',
  `status` ENUM('PENDING','PAID','FAILED','REFUNDED') NOT NULL DEFAULT 'PENDING',
  `method` VARCHAR(50) NULL,
  `reference` VARCHAR(200) NULL,
  `notes` TEXT NULL,
  `periodStart` DATETIME(3) NULL,
  `periodEnd` DATETIME(3) NULL,
  `paidAt` DATETIME(3) NULL,
  `createdById` CHAR(36) NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`),
  INDEX `Payment_tenantId_idx` (`tenantId`),
  INDEX `Payment_planId_idx` (`planId`),
  INDEX `Payment_status_idx` (`status`),
  INDEX `Payment_createdAt_idx` (`createdAt`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
