import { createHash } from "node:crypto";
import Link from "next/link";
import { requireUser } from "@/lib/dal";
import { prisma } from "@/lib/db";
import { getRoleLabel, type StoreRoleType } from "@/lib/rbac";
import { AcceptInviteButton } from "@/components/dashboard/accept-invite-button";
import { Button } from "@/components/ui/button";

export default async function AcceptInvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const user = await requireUser();
  const tokenHash = createHash("sha256").update(token).digest("hex");

  const invite = await prisma.storeInvite.findUnique({
    where: { tokenHash },
    include: { store: true },
  });

  const isInvalid = !invite || invite.revokedAt || invite.acceptedAt || invite.expiresAt < new Date();

  return (
    <div className="mx-auto max-w-md rounded-2xl border border-neutral-200 bg-white p-8 shadow-lift">
      {isInvalid ? (
        <div className="text-center">
          <h1 className="text-xl font-bold text-neutral-900">Invitation unavailable</h1>
          <p className="mt-2 text-sm text-neutral-500">
            This invitation link has expired, been revoked, or already been accepted.
          </p>
          <Link href="/dashboard" className="mt-5 inline-block">
            <Button variant="secondary">Go to dashboard</Button>
          </Link>
        </div>
      ) : (
        <div className="space-y-4">
          <h1 className="text-xl font-bold text-neutral-900">Join {invite.store.name}</h1>
          <p className="text-sm text-neutral-600">
            You&apos;ve been invited as{" "}
            <span className="font-semibold text-neutral-900">{getRoleLabel(invite.role as StoreRoleType)}</span>{" "}
            for <span className="font-mono text-xs">{invite.email}</span>.
          </p>
          <p className="text-xs text-neutral-400">Signed in as {user.email}</p>
          <AcceptInviteButton token={token} />
        </div>
      )}
    </div>
  );
}
