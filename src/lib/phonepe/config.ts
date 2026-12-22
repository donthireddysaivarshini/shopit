const MOCK_SALT_KEY = "mock-salt-key-do-not-use-in-prod";

export function getPhonePeConfig() {
  const envMode = process.env.PHONEPE_ENV;
  const merchantId = process.env.PHONEPE_MERCHANT_ID ?? "";
  const isProd = process.env.NODE_ENV === "production";
  const isMock = !isProd && (envMode === "mock" || !merchantId);

  if (!isMock) {
    const saltKey = process.env.PHONEPE_SALT_KEY;
    if (!merchantId || !saltKey) {
      throw new Error("PHONEPE_MERCHANT_ID and PHONEPE_SALT_KEY must be configured when PhonePe is not in mock mode.");
    }
    return {
      merchantId,
      saltKey,
      saltIndex: process.env.PHONEPE_SALT_INDEX ?? "1",
      baseUrl: process.env.PHONEPE_BASE_URL ?? "https://api-preprod.phonepe.com/apis/pg-sandbox",
      isMock: false as const,
    };
  }

  return {
    merchantId: merchantId || "MOCK_MERCHANT",
    saltKey: process.env.PHONEPE_SALT_KEY || MOCK_SALT_KEY,
    saltIndex: process.env.PHONEPE_SALT_INDEX ?? "1",
    baseUrl: process.env.PHONEPE_BASE_URL ?? "https://api-preprod.phonepe.com/apis/pg-sandbox",
    isMock: true as const,
  };
}
