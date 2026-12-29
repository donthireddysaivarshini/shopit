-- Alone in its migration: PostgreSQL cannot use a new enum value in the transaction that adds it.
ALTER TYPE "DiscountType" ADD VALUE 'FREE_SHIPPING';
ALTER TYPE "DiscountType" ADD VALUE 'BUY_X_GET_Y';
