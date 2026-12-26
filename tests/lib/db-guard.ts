const ALLOWED_TEST_HOSTS = new Set(["localhost", "127.0.0.1", "postgres"]);

export function isIsolatedTestDatabaseUrl(rawUrl: string | undefined): {
  ok: boolean;
  reason?: string;
} {
  if (!rawUrl || !rawUrl.trim()) {
    return { ok: false, reason: "DATABASE_URL is missing. Configure .env.test with a local *_test database." };
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { ok: false, reason: "DATABASE_URL is not a valid URL." };
  }

  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_TEST_HOSTS.has(host)) {
    return {
      ok: false,
      reason: `Refusing to run tests against non-local host "${host}". Point .env.test to localhost, 127.0.0.1, or CI postgres.`,
    };
  }

  const dbName = parsed.pathname.replace(/^\/+/, "");
  if (!dbName.endsWith("_test")) {
    return {
      ok: false,
      reason: `Refusing to run tests against database "${dbName}". Test database name must end with "_test" (e.g., shopit_test).`,
    };
  }

  return { ok: true };
}

export function assertIsolatedTestDatabase(rawUrl: string | undefined): void {
  const check = isIsolatedTestDatabaseUrl(rawUrl);
  if (!check.ok) {
    throw new Error(`[TEST DB GUARD] ${check.reason}`);
  }
}
