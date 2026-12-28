/** Runs once when the server starts, before the first request. */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { exitOnEnvProblems } = await import("@/lib/env-check");
    exitOnEnvProblems();
  }
}
