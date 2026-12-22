-- M03: Add TRIALING and EXPIRED enum values to SubscriptionStatus
-- Kept isolated from DML so Postgres commits enum values before M04 backfill uses them.

ALTER TYPE "SubscriptionStatus" ADD VALUE IF NOT EXISTS 'TRIALING';
ALTER TYPE "SubscriptionStatus" ADD VALUE IF NOT EXISTS 'EXPIRED';
