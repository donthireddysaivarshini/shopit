"use client";

import { useActionState } from "react";
import type { FormState } from "@/lib/actions/auth-actions";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";

type Props = {
  action: (state: FormState, formData: FormData) => Promise<FormState>;
  label: string;
  submitLabel: string;
};

function OneFieldForm({ action, label, submitLabel, input }: Props & { input: React.ComponentProps<typeof Input> & { name: string } }) {
  const [state, formAction, pending] = useActionState(action, { error: null });
  return (
    <form action={formAction} className="space-y-4">
      <div>
        <Label htmlFor={input.name}>{label}</Label>
        <Input id={input.name} required autoFocus {...input} />
      </div>
      {state.error && (
        <p role="alert" className="rounded-lg border border-black bg-neutral-50 px-3 py-2 text-xs font-medium text-black">
          {state.error}
        </p>
      )}
      <Button type="submit" disabled={pending} className="w-full">
        {pending ? "Checking..." : submitLabel}
      </Button>
    </form>
  );
}

export function CodeForm(props: Props) {
  return (
    <OneFieldForm
      {...props}
      input={{ name: "code", inputMode: "numeric", autoComplete: "one-time-code", maxLength: 6, pattern: "[0-9]{6}" }}
    />
  );
}

export function PasswordForm(props: Props) {
  return <OneFieldForm {...props} input={{ name: "password", type: "password", autoComplete: "current-password" }} />;
}
