-- TEFF Rewards: stamp recovery audit support.
--
-- Record the recovery of valid consumed stamps
-- following the revocation of a milestone reward.

ALTER TYPE "LoyaltyAuditAction"
ADD VALUE 'STAMP_RECOVERED';