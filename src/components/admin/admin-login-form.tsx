"use client";

import { useActionState } from "react";
import { adminLoginAction, type AdminLoginState } from "@/lib/actions/admin-actions";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";

const initialState: AdminLoginState = { error: null };

export function AdminLoginForm() {
  const [state, formAction, pending] = useActionState(adminLoginAction, initialState);

  return (
    <form action={formAction} className="space-y-4">
      <div>
        <Label htmlFor="admin-email">Super-Admin Email</Label>
        <Input id="admin-email" name="email" type="email" required />
      </div>
      <div>
        <Label htmlFor="admin-password">Password</Label>
        <Input id="admin-password" name="password" type="password" required />
      </div>
      <div>
        <Label htmlFor="admin-totp">2FA TOTP Code (if enabled)</Label>
        <Input id="admin-totp" name="totpCode" inputMode="numeric" maxLength={6} placeholder="123456" />
      </div>
      {state.error && <p className="text-sm font-medium text-neutral-900">{state.error}</p>}
      <Button type="submit" disabled={pending} className="w-full">
        {pending ? "Signing in..." : "Sign in to Super-Admin"}
      </Button>
    </form>
  );
}
