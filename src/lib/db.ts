import { Pool } from "pg";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
  pgPool: Pool | undefined;
};

function normalizePgConnectionString(raw: string | undefined): string | undefined {
  if (!raw) return raw;
  // Explicitly use sslmode=verify-full when sslmode=require is present to silence pg-connection-string v3 deprecation warnings
  if (raw.includes("sslmode=require") && !raw.includes("uselibpqcompat=")) {
    return raw.replace("sslmode=require", "sslmode=verify-full");
  }
  return raw;
}

const pool =
  globalForPrisma.pgPool ??
  new Pool({
    connectionString: normalizePgConnectionString(process.env.DATABASE_URL),
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 15_000,
    keepAlive: true,
    keepAliveInitialDelayMillis: 10_000,
  });

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.pgPool = pool;
}

const adapter = new PrismaPg(pool);

export const prisma = globalForPrisma.prisma ?? new PrismaClient({ adapter });

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}
