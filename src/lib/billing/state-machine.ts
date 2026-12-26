export type SubscriptionLifecycleStatus =
  | "PENDING"
  | "TRIALING"
  | "ACTIVE"
  | "GRACE"
  | "PAUSED"
  | "CANCELLED";

const SUBSCRIPTION_TRANSITIONS: Record<
  SubscriptionLifecycleStatus,
  ReadonlySet<SubscriptionLifecycleStatus>
> = {
  PENDING: new Set(["ACTIVE", "CANCELLED"]),
  TRIALING: new Set(["ACTIVE", "GRACE", "PAUSED", "CANCELLED"]),
  ACTIVE: new Set(["GRACE", "CANCELLED"]),
  GRACE: new Set(["ACTIVE", "PAUSED", "CANCELLED"]),
  PAUSED: new Set(["ACTIVE", "CANCELLED"]),
  CANCELLED: new Set(["ACTIVE"]),
};

export function canTransitionSubscriptionStatus(
  from: SubscriptionLifecycleStatus,
  to: SubscriptionLifecycleStatus
): boolean {
  return SUBSCRIPTION_TRANSITIONS[from].has(to);
}

/**
 * Deterministic entitlement check supporting time-travel testing across
 * trial end and grace period windows (AC-BIL-01).
 */
export function isSubscriptionEntitledAt(input: {
  status: SubscriptionLifecycleStatus;
  trialEndsAt?: Date | null;
  graceEndsAt?: Date | null;
  now?: Date;
}): boolean {
  const nowMs = (input.now ?? new Date()).getTime();
  if (input.status === "ACTIVE") return true;
  if (input.status === "TRIALING") {
    return Boolean(input.trialEndsAt && input.trialEndsAt.getTime() > nowMs);
  }
  if (input.status === "GRACE") {
    return Boolean(input.graceEndsAt && input.graceEndsAt.getTime() > nowMs);
  }
  return false;
}

/**
 * Enforces AC-ADM-01: admin impersonation requires verified TOTP/2FA and an
 * explicit non-empty audit reason.
 */
export function canAdminImpersonateStore(input: {
  adminMfaVerified: boolean;
  reason: string;
}): { allowed: boolean; error?: string } {
  if (!input.adminMfaVerified) {
    return { allowed: false, error: "Admin 2FA verification is required before impersonation." };
  }
  if (input.reason.trim().length < 5) {
    return { allowed: false, error: "A clear audit reason (min 5 chars) is required for impersonation." };
  }
  return { allowed: true };
}
