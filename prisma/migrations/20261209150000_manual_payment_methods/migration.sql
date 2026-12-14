-- Manual payment options that work without an online payment gateway.
-- The super admin can enable PayPal and/or Google Pay, store the payment
-- details, and record received payments manually.
ALTER TABLE `PaymentGatewayConfig`
  ADD COLUMN `manualPayPalEnabled` BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN `paypalLink` VARCHAR(500) NULL,
  ADD COLUMN `manualGooglePayEnabled` BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN `googlePayUpiId` VARCHAR(200) NULL,
  ADD COLUMN `manualPaymentNote` VARCHAR(500) NULL;
