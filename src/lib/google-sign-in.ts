import { prisma } from "@/lib/db";

export type GoogleDecision = "ALLOW" | "REFUSE" | "LINK";

/**
 * AU-04: Google may log in a linked or a new account. An account that exists but was never linked
 * is not opened: its owner first confirms once with the password.
 */
export async function decideGoogleSignIn(input: {
  providerAccountId: string;
  email: string | null | undefined;
  emailVerified: boolean;
}): Promise<GoogleDecision> {
  const linked = await prisma.account.findUnique({
    where: { provider_providerAccountId: { provider: "google", providerAccountId: input.providerAccountId } },
    select: { id: true },
  });
  if (linked) return "ALLOW";
  if (!input.emailVerified || !input.email) return "REFUSE";
  const existing = await prisma.user.findUnique({ where: { email: input.email.trim().toLowerCase() }, select: { id: true } });
  return existing ? "LINK" : "ALLOW";
}
