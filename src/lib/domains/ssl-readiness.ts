/**
 * Enforces AC-DOM-01: a merchant custom domain is eligible for TLS provisioning
 * and live storefront routing ONLY when both TXT ownership verification and
 * A/CNAME routing verification succeed, and the store is not suspended.
 */
export function canActivateCustomDomain(input: {
  txtVerified: boolean;
  routingVerified: boolean;
  storeStatus: string;
}): { allowed: boolean; reason?: string } {
  if (input.storeStatus.trim().toUpperCase() === "SUSPENDED") {
    return { allowed: false, reason: "Suspended stores cannot activate custom domains." };
  }
  if (!input.txtVerified) {
    return { allowed: false, reason: "DNS TXT ownership verification is pending." };
  }
  if (!input.routingVerified) {
    return { allowed: false, reason: "DNS A/CNAME routing verification is pending." };
  }
  return { allowed: true };
}

/**
 * Operational backup freshness guard (AC-OPS-01).
 */
export function evaluateBackupFreshness(input: {
  lastBackupAt: Date | null;
  maxAgeHours?: number;
  now?: Date;
}): { healthy: boolean; ageHours: number | null } {
  if (!input.lastBackupAt) return { healthy: false, ageHours: null };
  const nowMs = (input.now ?? new Date()).getTime();
  const maxHours = input.maxAgeHours ?? 26;
  const ageHours = Math.max(0, (nowMs - input.lastBackupAt.getTime()) / (1000 * 60 * 60));
  return { healthy: ageHours <= maxHours, ageHours: Math.round(ageHours * 10) / 10 };
}
