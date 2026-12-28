import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

describe(".env.example completeness & secret hygiene", () => {
  it("lists every variable the code reads", () => {
    const read = new Set<string>();
    const visit = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (entry.name !== "generated") visit(full);
        } else if (/\.tsx?$/.test(entry.name)) {
          for (const m of readFileSync(full, "utf8").matchAll(/process\.env\.([A-Z][A-Z0-9_]+)/g)) read.add(m[1]);
        }
      }
    };
    ["src", "scripts", "prisma"].forEach(visit);
    ["NODE_ENV", "NEXT_RUNTIME"].forEach((name) => read.delete(name));
    const listed = readFileSync(".env.example", "utf8");
    expect([...read].filter((name) => !new RegExp(`^${name}=`, "m").test(listed))).toEqual([]);
  });

  it("documents every required platform env var without sample secrets", () => {
    const content = readFileSync(".env.example", "utf8");
    const requiredKeys = [
      "DATABASE_URL",
      "NEXTAUTH_SECRET",
      "NEXTAUTH_URL",
      "NEXT_PUBLIC_ROOT_DOMAIN",
      "SHOPPER_AUTH_SECRET",
      "ADMIN_AUTH_SECRET",
      "AUTH_GOOGLE_ID",
      "AUTH_GOOGLE_SECRET",
      "INTEGRATION_ENCRYPTION_KEY",
      "INTEGRATION_ENCRYPTION_KEY_V2",
      "INTEGRATION_ENCRYPTION_ACTIVE_VERSION",
      "PHONEPE_ENV",
      "PHONEPE_MERCHANT_ID",
      "PHONEPE_SALT_KEY",
      "PHONEPE_SALT_INDEX",
      "PHONEPE_BASE_URL",
      "RAZORPAY_KEY_ID",
      "RAZORPAY_KEY_SECRET",
      "RAZORPAY_WEBHOOK_SECRET",
      "MSG91_AUTH_KEY",
      "MSG91_TEMPLATE_ID",
      "B2_BUCKET",
      "B2_ENDPOINT",
      "B2_REGION",
      "B2_ACCESS_KEY_ID",
      "B2_SECRET_ACCESS_KEY",
      "CDN_BASE_URL",
      "CADDY_ASK_SECRET",
      "SHOPIT_EDGE_IP",
      "SHOPIT_EDGE_CNAME",
      "REDIS_URL",
      "DEV_EXPOSE_TOKENS",
      "SEED_DEMO_PASSWORD",
    ];

    for (const key of requiredKeys) {
      expect(content).toContain(`${key}=`);
    }
    expect(content).not.toContain("099eb0cd-02cf-4e2a-8aca-3e6c6aff0399");
    expect(content).not.toContain("PGTESTPAYUAT");
  });
});
