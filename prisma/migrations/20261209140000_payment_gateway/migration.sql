-- Platform-wide online payment gateway configuration, managed by the
-- super admin. API secrets are stored encrypted (AES-256-GCM) and are never
-- returned to the browser.
CREATE TABLE `PaymentGatewayConfig` (
  `id` VARCHAR(20) NOT NULL DEFAULT 'global',
  `provider` ENUM('RAZORPAY','STRIPE') NOT NULL DEFAULT 'RAZORPAY',
  `mode` ENUM('TEST','LIVE') NOT NULL DEFAULT 'TEST',
  `enabled` BOOLEAN NOT NULL DEFAULT false,
  `keyId` VARCHAR(255) NULL,
  `encryptedKeySecret` TEXT NULL,
  `keySecretLastFour` VARCHAR(20) NULL,
  `encryptedWebhookSecret` TEXT NULL,
  `webhookSecretLastFour` VARCHAR(20) NULL,
  `updatedBy` CHAR(36) NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
