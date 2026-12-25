"use client";

import { useActionState } from "react";
import { submitContactMessageAction, type ContentActionState } from "@/lib/actions/storefront-content-actions";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";

const initialState: ContentActionState = { error: null, success: null };

export function StoreContactForm({ subdomainParam }: { subdomainParam: string }) {
  const [state, formAction, pending] = useActionState(
    submitContactMessageAction.bind(null, subdomainParam),
    initialState
  );

  return (
    <form action={formAction} className="space-y-4 rounded-2xl border border-neutral-200 bg-white p-6 shadow-lift">
      <div>
        <Label htmlFor="contact-name">Your name</Label>
        <Input id="contact-name" name="name" required />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <Label htmlFor="contact-email">Email</Label>
          <Input id="contact-email" name="email" type="email" required />
        </div>
        <div>
          <Label htmlFor="contact-phone">Phone (optional)</Label>
          <Input id="contact-phone" name="phone" type="tel" />
        </div>
      </div>
      <div>
        <Label htmlFor="contact-message">Message</Label>
        <textarea
          id="contact-message"
          name="message"
          rows={4}
          required
          className="w-full rounded-xl border border-neutral-300 px-3 py-2 text-sm text-neutral-900"
        />
      </div>
      {state.error && <p className="text-sm text-neutral-900">{state.error}</p>}
      {state.success && <p className="text-sm font-medium text-neutral-900">{state.success}</p>}
      <Button type="submit" disabled={pending}>
        {pending ? "Sending..." : "Send message"}
      </Button>
    </form>
  );
}
