-- One-time codes for an administrator who lost the phone; only their hashes are kept.
ALTER TABLE "AdminUser" ADD COLUMN "recoveryCodeHashes" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
