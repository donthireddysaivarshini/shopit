"use client";

import { useActionState, useState, useTransition } from "react";
import {
  inviteStaffAction,
  revokeInviteAction,
  revokeStaffAction,
  updateStaffRoleAction,
  type InviteFormState,
} from "@/lib/actions/staff-actions";
import { getRoleLabel, type StoreRoleType } from "@/lib/rbac";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { TableBody, TableContainer, TableHead } from "@/components/ui/table";

export type StaffMemberRow = {
  id: string;
  userId: string;
  role: StoreRoleType;
  user: { id: string; name: string | null; email: string };
};

export type PendingInviteRow = {
  id: string;
  email: string;
  role: StoreRoleType;
  expiresAt: string;
  emailStatus: string | null;
};

function emailStatusLabel(status: string | null): string {
  if (status === "SENT") return "Email sent";
  if (status === "QUEUED" || status === "SENDING") return "Email is being sent";
  return "Email not sent — copy the link instead";
}

const initialState: InviteFormState = { error: null, inviteUrl: null };

export function StaffManager({
  storeId,
  currentUserId,
  members,
  invites,
}: {
  storeId: string;
  currentUserId: string;
  members: StaffMemberRow[];
  invites: PendingInviteRow[];
}) {
  const boundInvite = inviteStaffAction.bind(null, storeId);
  const [state, formAction, pending] = useActionState(boundInvite, initialState);
  const [copied, setCopied] = useState(false);
  const [busy, startTransition] = useTransition();

  return (
    <div className="space-y-8">
      <form action={formAction} className="space-y-4 rounded-2xl border border-neutral-200 bg-white p-6 shadow-lift">
        <h2 className="text-base font-bold text-neutral-900">Invite a team member</h2>
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="sm:col-span-2">
            <Label htmlFor="email">Email address</Label>
            <Input id="email" name="email" type="email" required placeholder="staff@yourbrand.com" />
          </div>
          <div>
            <Label htmlFor="role">Role</Label>
            <Select id="role" name="role" defaultValue="ORDER_STAFF">
              <option value="MANAGER">Manager</option>
              <option value="ORDER_STAFF">Order staff</option>
              <option value="CATALOG_STAFF">Catalog staff</option>
            </Select>
          </div>
        </div>
        {state.error && <p className="text-sm text-neutral-900">{state.error}</p>}
        {state.inviteUrl && (
          <div className="rounded-xl border border-neutral-300 bg-neutral-50 p-4 text-sm text-neutral-900">
            <p className="font-semibold">Invite link created (expires in 7 days):</p>
            <div className="mt-2 flex items-center gap-2">
              <input
                readOnly
                value={state.inviteUrl}
                className="w-full rounded-lg border border-neutral-300 bg-white px-2.5 py-1.5 font-mono text-xs text-neutral-900"
              />
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  void navigator.clipboard.writeText(state.inviteUrl!);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 2000);
                }}
              >
                {copied ? "Copied" : "Copy"}
              </Button>
            </div>
          </div>
        )}
        <Button type="submit" disabled={pending}>
          {pending ? "Creating invite..." : "Send invite"}
        </Button>
      </form>

      {invites.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-neutral-500">Pending invitations</h2>
          <TableContainer>
            <TableHead>
              <tr>
                <th className="px-4 py-3">Email</th>
                <th className="px-4 py-3">Role</th>
                <th className="px-4 py-3">Expires</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </TableHead>
            <TableBody>
              {invites.map((invite) => (
                <tr key={invite.id}>
                  <td className="px-4 py-3 font-medium text-neutral-900">
                    {invite.email}
                    <span className="block text-xs font-normal text-neutral-500">{emailStatusLabel(invite.emailStatus)}</span>
                  </td>
                  <td className="px-4 py-3">{getRoleLabel(invite.role)}</td>
                  <td className="px-4 py-3 text-neutral-500">
                    {new Date(invite.expiresAt).toLocaleDateString("en-IN")}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => startTransition(() => revokeInviteAction(storeId, invite.id))}
                      className="text-xs font-semibold text-neutral-900 hover:underline disabled:opacity-50"
                    >
                      Revoke
                    </button>
                  </td>
                </tr>
              ))}
            </TableBody>
          </TableContainer>
        </section>
      )}

      <section className="space-y-3">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-neutral-500">Active team members</h2>
        <TableContainer>
          <TableHead>
            <tr>
              <th className="px-4 py-3">Member</th>
              <th className="px-4 py-3">Role</th>
              <th className="px-4 py-3 text-right">Action</th>
            </tr>
          </TableHead>
          <TableBody>
            {members.map((member) => {
              const isSelfOrOwner = member.role === "OWNER" || member.userId === currentUserId;
              return (
                <tr key={member.id}>
                  <td className="px-4 py-3">
                    <p className="font-medium text-neutral-900">{member.user.name || member.user.email}</p>
                    <p className="text-xs text-neutral-500">{member.user.email}</p>
                  </td>
                  <td className="px-4 py-3">
                    {isSelfOrOwner ? (
                      <span className="rounded-full bg-brand-50 px-2.5 py-1 text-xs font-semibold text-brand-700">
                        {getRoleLabel(member.role)}
                      </span>
                    ) : (
                      <form action={updateStaffRoleAction.bind(null, storeId, member.id)} className="flex items-center gap-2">
                        <Select name="role" defaultValue={member.role} className="w-40 py-1 text-xs">
                          <option value="MANAGER">Manager</option>
                          <option value="ORDER_STAFF">Order staff</option>
                          <option value="CATALOG_STAFF">Catalog staff</option>
                        </Select>
                        <Button type="submit" variant="ghost" className="px-2.5 py-1 text-xs">
                          Save
                        </Button>
                      </form>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right">
                    {!isSelfOrOwner && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          if (!confirm(`Revoke ${member.user.email}'s access immediately?`)) return;
                          startTransition(() => revokeStaffAction(storeId, member.id));
                        }}
                        className="text-xs font-semibold text-neutral-900 hover:underline disabled:opacity-50"
                      >
                        Revoke access
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </TableBody>
        </TableContainer>
      </section>
    </div>
  );
}
