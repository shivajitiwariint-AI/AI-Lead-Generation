-- Desired run state for the local Ollama worker (additive).
-- The Super Admin UI writes it; a local supervisor enforces it.
CREATE TABLE `LocalWorkerControl` (
  `tenantId` CHAR(36) NOT NULL,
  `desiredState` VARCHAR(20) NOT NULL DEFAULT 'running',
  `updatedBy` CHAR(36) NULL,
  `updatedAt` DATETIME(3) NOT NULL,
  PRIMARY KEY (`tenantId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
