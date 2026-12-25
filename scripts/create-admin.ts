import "dotenv/config";
import readline from "node:readline";
import bcrypt from "bcryptjs";
import { PrismaClient } from "../src/generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

type AdminRole = "SUPER_ADMIN" | "SUPPORT" | "FINANCE";
const VALID_ROLES = new Set<AdminRole>(["SUPER_ADMIN", "SUPPORT", "FINANCE"]);

export type BootstrapAdminInput = {
  email: string;
  password: string;
  role?: AdminRole;
  name?: string;
  resetPassword?: boolean;
};

export type BootstrapAdminResult =
  | { status: "created"; id: string; email: string; role: string }
  | { status: "updated"; id: string; email: string; role: string }
  | { status: "exists"; id: string; email: string; role: string };

export async function createOrEnsureAdmin(
  db: Pick<PrismaClient, "adminUser">,
  input: BootstrapAdminInput
): Promise<BootstrapAdminResult> {
  const email = input.email.trim().toLowerCase();
  if (!email || !email.includes("@")) {
    throw new Error("A valid --email address is required.");
  }
  const role: AdminRole = input.role ?? "SUPER_ADMIN";
  if (!VALID_ROLES.has(role)) {
    throw new Error(`Invalid role "${role}". Must be SUPER_ADMIN, SUPPORT, or FINANCE.`);
  }
  if (!input.password || input.password.length < 12) {
    throw new Error("Admin password must be at least 12 characters long.");
  }

  const existing = await db.adminUser.findUnique({ where: { email } });
  if (existing) {
    if (!input.resetPassword) {
      return { status: "exists", id: existing.id, email: existing.email, role: existing.role };
    }
    const passwordHash = await bcrypt.hash(input.password, 12);
    const updated = await db.adminUser.update({
      where: { id: existing.id },
      data: { passwordHash, role, isActive: true },
    });
    return { status: "updated", id: updated.id, email: updated.email, role: updated.role };
  }

  const passwordHash = await bcrypt.hash(input.password, 12);
  const created = await db.adminUser.create({
    data: {
      email,
      name: input.name?.trim() || "Platform Admin",
      passwordHash,
      role,
      isActive: true,
      totpSecretEnc: null, // Forces mandatory TOTP enrolment on first login (ADR-030)
    },
  });
  return { status: "created", id: created.id, email: created.email, role: created.role };
}

function readHiddenStdin(promptText: string): Promise<string> {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    process.stdout.write(promptText);
    rl.question("", (answer) => {
      rl.close();
      resolve(answer);
    });
  });
}

async function runCli() {
  const args = process.argv.slice(2);
  let email = "";
  let role: AdminRole = "SUPER_ADMIN";
  let name = "Platform Admin";
  let resetPassword = false;

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--email" && args[i + 1]) email = args[++i];
    else if (arg === "--role" && args[i + 1]) role = args[++i].toUpperCase() as AdminRole;
    else if (arg === "--name" && args[i + 1]) name = args[++i];
    else if (arg === "--reset-password") resetPassword = true;
    else if (arg === "--password") {
      throw new Error("Do not pass --password as a CLI flag. Set ADMIN_BOOTSTRAP_PASSWORD or enter via stdin.");
    }
  }

  const password =
    process.env.ADMIN_BOOTSTRAP_PASSWORD?.trim() ||
    (await readHiddenStdin("Enter initial admin password (min 12 chars): "));

  const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL });
  const prisma = new PrismaClient({ adapter });

  try {
    const result = await createOrEnsureAdmin(prisma, { email, password, role, name, resetPassword });
    if (result.status === "exists") {
      console.log(`Admin already exists (${result.email}, role=${result.role}); no changes made.`);
    } else {
      console.log(`Admin ${result.status}: ${result.email} (role=${result.role}).`);
    }
  } finally {
    await prisma.$disconnect();
  }
}

const isDirectRun = process.argv[1]?.replace(/\\/g, "/").endsWith("scripts/create-admin.ts");
if (isDirectRun) {
  runCli().catch((err) => {
    console.error(err instanceof Error ? err.message : "Failed to bootstrap admin.");
    process.exit(1);
  });
}
