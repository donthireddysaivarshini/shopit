import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe(".env.example completeness & secret hygiene", () => {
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
