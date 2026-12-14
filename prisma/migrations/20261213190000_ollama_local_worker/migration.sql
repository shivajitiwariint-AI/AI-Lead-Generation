-- Ollama/local-worker bridge (additive).
-- The deployed app never connects to the owner's localhost: a trusted worker
-- on that machine polls the DB and talks to 127.0.0.1:11434.

ALTER TABLE `AIModel`
  ADD COLUMN `availability` VARCHAR(20) NOT NULL DEFAULT 'unknown',
  ADD COLUMN `availabilityReason` VARCHAR(300) NULL,
  ADD COLUMN `lastSeenAt` DATETIME(3) NULL;

CREATE INDEX `AIModel_providerId_availability_idx` ON `AIModel`(`providerId`, `availability`);

CREATE TABLE `LocalWorker` (
  `id` CHAR(36) NOT NULL,
  `workerId` VARCHAR(100) NOT NULL,
  `tenantId` CHAR(36) NOT NULL,
  `status` VARCHAR(20) NOT NULL DEFAULT 'offline',
  `ollamaBaseUrl` VARCHAR(200) NOT NULL DEFAULT 'http://127.0.0.1:11434',
  `ollamaReachable` BOOLEAN NOT NULL DEFAULT false,
  `installedModels` JSON NULL,
  `lastHeartbeatAt` DATETIME(3) NULL,
  `lastError` TEXT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE INDEX `LocalWorker_workerId_key` (`workerId`),
  INDEX `LocalWorker_tenantId_idx` (`tenantId`),
  INDEX `LocalWorker_lastHeartbeatAt_idx` (`lastHeartbeatAt`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `LocalInferenceRun` (
  `id` CHAR(36) NOT NULL,
  `tenantId` CHAR(36) NOT NULL,
  `workerId` CHAR(36) NULL,
  `modelKey` VARCHAR(200) NOT NULL,
  `purpose` VARCHAR(50) NOT NULL,
  `status` VARCHAR(30) NOT NULL DEFAULT 'queued',
  `prompt` TEXT NULL,
  `response` TEXT NULL,
  `error` TEXT NULL,
  `latencyMs` INTEGER NULL,
  `requestedBy` CHAR(36) NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `finishedAt` DATETIME(3) NULL,
  PRIMARY KEY (`id`),
  INDEX `LocalInferenceRun_tenantId_createdAt_idx` (`tenantId`, `createdAt`),
  INDEX `LocalInferenceRun_status_idx` (`status`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
