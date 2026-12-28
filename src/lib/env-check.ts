/**
 * Start-up check (AC-OPS-07, OPS-08): the app and the worker refuse to start in production with
 * a missing or unsafe setting, and name it. Values are never printed.
 */
const REQUIRED_IN_PRODUCTION = [
  "DATABASE_URL",
  "REDIS_URL",
  "NEXTAUTH_SECRET",
  "SHOPPER_AUTH_SECRET",
  "ADMIN_AUTH_SECRET",
  "INTEGRATION_ENCRYPTION_KEY",
  "NEXT_PUBLIC_ROOT_DOMAIN",
  "STORE_ROOT_DOMAIN",
];

const MIN_SECRET_LENGTH = 32;
const SECRETS = ["NEXTAUTH_SECRET", "SHOPPER_AUTH_SECRET", "ADMIN_AUTH_SECRET"];

export function findEnvProblems(env: Record<string, string | undefined>): string[] {
  if (env.NODE_ENV !== "production") return [];
  const problems = REQUIRED_IN_PRODUCTION.filter((name) => !env[name]?.trim()).map((name) => `${name} is missing`);
  for (const name of SECRETS) {
    const value = env[name]?.trim();
    if (value && (value.length < MIN_SECRET_LENGTH || value.startsWith("replace-with"))) {
      problems.push(`${name} must be a random value of at least ${MIN_SECRET_LENGTH} characters`);
    }
  }
  if (env.DEV_EXPOSE_TOKENS === "true") problems.push("DEV_EXPOSE_TOKENS must not be on in production");
  // Next.js reads 127.0.0.1 as "localhost" in the proxy but not in its router, so every store page
  // would be sent out as an external request and answer 404.
  if (env.HOSTNAME === "127.0.0.1" || env.HOSTNAME === "::1") {
    problems.push("HOSTNAME must be 0.0.0.0 or localhost, not a loopback address");
  }
  return problems;
}

export function exitOnEnvProblems(): void {
  const problems = findEnvProblems(process.env);
  if (problems.length === 0) return;
  console.error(`[startup] Refusing to start:\n${problems.map((p) => `  - ${p}`).join("\n")}`);
  process.exit(1);
}
