/**
 * Validates login callbackUrl to prevent open-redirect vulnerabilities (Phase 2).
 * Only allows safe relative app paths starting with a single "/".
 */
export function sanitizeCallbackUrl(raw: string | null | undefined, fallback = "/dashboard"): string {
  if (!raw) return fallback;
  const trimmed = raw.trim();
  if (!trimmed.startsWith("/")) return fallback;
  if (trimmed.startsWith("//")) return fallback;
  if (trimmed.includes("\\")) return fallback;
  if (/[\r\n]/.test(trimmed)) return fallback;
  return trimmed;
}

export type StaffInviteSnapshot = {
  email: string;
  revokedAt: Date | null;
  acceptedAt: Date | null;
  expiresAt: Date;
};

/**
 * Validates whether a signed-in user may accept a staff invitation (Phase 2).
 */
export function canAcceptStaffInvite(input: {
  invite: StaffInviteSnapshot | null;
  userEmail: string | null | undefined;
  now?: Date;
}): { ok: true } | { ok: false; error: string } {
  const now = input.now ?? new Date();
  const { invite, userEmail } = input;

  if (!invite || invite.revokedAt || invite.acceptedAt || invite.expiresAt < now) {
    return { ok: false, error: "This invitation is invalid, expired, or has already been used." };
  }
  if (!userEmail || userEmail.trim().toLowerCase() !== invite.email.trim().toLowerCase()) {
    return {
      ok: false,
      error: `This invitation was sent to ${invite.email}. Please sign in with that email address to accept.`,
    };
  }
  return { ok: true };
}
