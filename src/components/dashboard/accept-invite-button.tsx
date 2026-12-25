"use client";

import { useActionState } from "react";
import { acceptInviteAction, type AcceptInviteState } from "@/lib/actions/staff-actions";
import { Button } from "@/components/ui/button";

const initialState: AcceptInviteState = { error: null };

export function AcceptInviteButton({ token }: { token: string }) {
  const bound = acceptInviteAction.bind(null, token);
  const [state, formAction, pending] = useActionState(bound, initialState);

  return (
    <form action={formAction} className="space-y-3">
      {state.error && <p className="text-sm text-neutral-900">{state.error}</p>}
      <Button type="submit" disabled={pending} className="w-full">
        {pending ? "Joining store..." : "Accept invitation"}
      </Button>
    </form>
  );
}
