/**
 * Validates login callbackUrl to prevent open-redirect vulnerabilities (Phase 2).
 * Only allows safe relative app paths starting with a single "/".
 */
export function sanitizeCallbackUrl(raw: string | null | undefined, fallback = "/dashboard"): string {
  if (!raw) return fallback;
  const trimmed = raw.trim();
  // Only pages behind the login make sense as a target (AU-02).
  if (!/^\/(dashboard|preview)(\/|\?|$)/.test(trimmed)) return fallback;
  if (trimmed.startsWith("//")) return fallback;
  if (trimmed.includes("\\")) return fallback;
  if (/[\r\n]/.test(trimmed)) return fallback;
  return trimmed;
}
