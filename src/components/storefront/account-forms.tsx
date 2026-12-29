"use client";

import clsx from "clsx";
import Link from "next/link";
import { startTransition, useActionState, useId, useState, useTransition, type ComponentProps, type FormEvent, type ReactNode } from "react";
import {
  changeShopperPasswordAction, confirmShopperCodeAction, deleteShopperAccountAction, loginShopperAction, logoutShopperEverywhereAction, registerShopperAction, requestAccountDeletionAction,
  requestShopperEmailCodeAction, requestShopperPasswordResetAction, resendShopperCodeAction, resetShopperPasswordAction,
} from "@/lib/actions/shopper-auth-actions";
import { deleteShopperAddressAction, saveShopperAddressAction, setDefaultShopperAddressAction, updateShopperProfileAction } from "@/lib/actions/shopper-actions";
import { INDIAN_STATE_CODES } from "@/lib/gstin";
import { accountLink } from "./account-styles";

type State = { error: string | null; success?: string };
export const accountButton = "inline-flex min-h-11 items-center justify-center rounded-(--r-button,0.5rem) border border-(--store-primary) bg-(--store-primary) px-6 text-sm font-medium text-[var(--c-primary-text,#fff)] disabled:opacity-50";
const quietButton = "inline-flex min-h-11 items-center text-sm underline underline-offset-4 disabled:opacity-50";

export function Field({ label, hint, className, ...props }: { label: string; hint?: string } & ComponentProps<"input">) {
  const id = useId();
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1 block text-sm">{label}</label>
      <input id={id} aria-describedby={hint ? `${id}-hint` : undefined} className="h-11 w-full rounded-(--r-corner,0.5rem) border border-current/30 bg-transparent px-3 text-base" {...props} />
      {hint && <p id={`${id}-hint`} className="mt-1 text-xs opacity-75">{hint}</p>}
    </div>
  );
}

function ActionForm<S extends State>({ action, initial, submit, children, footer }: { action: (state: Awaited<S>, data: FormData) => Promise<S>; initial: Awaited<S>; submit: string; children: ReactNode; footer?: ReactNode }) {
  const [state, run, pending] = useActionState(action, initial);
  return (
    <form
      className="space-y-4"
      onSubmit={(event: FormEvent<HTMLFormElement>) => {
        event.preventDefault(); // typed text stays in the fields after a refusal
        const data = new FormData(event.currentTarget);
        startTransition(() => run(data));
      }}
    >
      {children}
      {state.error && <p role="alert" className="border-l-2 border-current pl-3 text-sm">{state.error}</p>}
      {state.success && <p role="status" className="text-sm">{state.success}</p>}
      <div className="flex flex-wrap items-center gap-5">
        <button type="submit" disabled={pending} className={accountButton}>{pending ? "Please wait..." : submit}</button>
        {footer}
      </div>
    </form>
  );
}
const start: State = { error: null };
const NewPassword = ({ name = "password", label = "Password" }: { name?: string; label?: string }) => <Field label={label} name={name} type="password" autoComplete="new-password" minLength={8} maxLength={72} required hint="At least 8 characters." />;

export function LoginForms({ param, returnTo, paths }: { param: string; returnTo: string; paths: { register: string; forgot: string } }) {
  const [withCode, setWithCode] = useState(false);
  const email = <Field label="Email" name="email" type="email" autoComplete="email" required maxLength={254} />;
  return (
    <div className="space-y-6">
      <ActionForm key={String(withCode)} action={(withCode ? requestShopperEmailCodeAction : loginShopperAction).bind(null, param)} initial={start} submit={withCode ? "Email me a code" : "Sign in"} footer={!withCode && <Link href={paths.forgot} className={accountLink}>Forgot password?</Link>}>
        <input type="hidden" name="returnTo" value={returnTo} />
        {email}
        {!withCode && <Field label="Password" name="password" type="password" autoComplete="current-password" required maxLength={200} />}
      </ActionForm>
      <button type="button" className={quietButton} onClick={() => setWithCode(!withCode)}>{withCode ? "Sign in with a password" : "Sign in with an emailed code instead"}</button>
      <p className="border-t border-current/15 pt-5 text-sm">New here? <Link href={paths.register} className="underline underline-offset-4">Create an account</Link></p>
    </div>
  );
}

export function RegisterForm({ param, returnTo, loginPath, privacyPath }: { param: string; returnTo: string; loginPath: string; privacyPath: string | null }) {
  return (
    <div className="space-y-6">
      <ActionForm action={registerShopperAction.bind(null, param)} initial={start} submit="Create account">
        <input type="hidden" name="returnTo" value={returnTo} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="First name" name="firstName" autoComplete="given-name" required maxLength={60} />
          <Field label="Last name (optional)" name="lastName" autoComplete="family-name" maxLength={60} />
        </div>
        <Field label="Email" name="email" type="email" autoComplete="email" required maxLength={254} />
        <NewPassword />
        <label className="flex items-start gap-3 text-sm"><input type="checkbox" name="acceptsMarketing" className="mt-1" /> Send me news and offers by email. I can stop this at any time.</label>
        {privacyPath && <p className="text-xs opacity-75">How we use your details: <Link href={privacyPath} className="underline">privacy policy</Link>.</p>}
      </ActionForm>
      <p className="border-t border-current/15 pt-5 text-sm">Have an account? <Link href={loginPath} className="underline underline-offset-4">Sign in</Link></p>
    </div>
  );
}

const Code = () => <Field label="6-digit code" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required className="max-w-48" />;

function ResendCode({ param }: { param: string }) {
  const [message, setMessage] = useState<string | null>(null);
  const [pending, begin] = useTransition();
  return (
    <span>
      <button type="button" disabled={pending} className={quietButton} onClick={() => begin(async () => setMessage((await resendShopperCodeAction(param)).error ?? "We sent a new code."))}>Send again</button>
      {message && <span role="status" className="ml-3 text-sm">{message}</span>}
    </span>
  );
}

export function VerifyForm({ param, devCode }: { param: string; devCode?: string }) {
  return (
    <ActionForm action={confirmShopperCodeAction.bind(null, param)} initial={start} submit="Continue" footer={<ResendCode param={param} />}>
      <Code />
      {devCode && <p className="text-xs">Test code: {devCode}</p>}
    </ActionForm>
  );
}

export function ForgotPasswordForm({ param }: { param: string }) {
  return (
    <ActionForm action={requestShopperPasswordResetAction.bind(null, param)} initial={start} submit="Send code">
      <Field label="Email" name="email" type="email" autoComplete="email" required maxLength={254} />
    </ActionForm>
  );
}

export function ResetPasswordForm({ param, devCode }: { param: string; devCode?: string }) {
  return (
    <ActionForm action={resetShopperPasswordAction.bind(null, param)} initial={start} submit="Save new password" footer={<ResendCode param={param} />}>
      <Code />
      {devCode && <p className="text-xs">Test code: {devCode}</p>}
      <NewPassword label="New password" />
    </ActionForm>
  );
}

export function ProfileForm({ param, profile }: { param: string; profile: { firstName: string | null; lastName: string | null; phone: string | null; acceptsMarketing: boolean } }) {
  return (
    <ActionForm action={updateShopperProfileAction.bind(null, param)} initial={start} submit="Save">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="First name" name="firstName" autoComplete="given-name" required maxLength={60} defaultValue={profile.firstName ?? ""} />
        <Field label="Last name" name="lastName" autoComplete="family-name" maxLength={60} defaultValue={profile.lastName ?? ""} />
      </div>
      <Field label="Mobile number" name="phone" type="tel" autoComplete="tel" defaultValue={profile.phone ?? ""} hint="Used for deliveries only, not to sign in." />
      <label className="flex items-start gap-3 text-sm"><input type="checkbox" name="acceptsMarketing" defaultChecked={profile.acceptsMarketing} className="mt-1" /> Send me news and offers by email.</label>
    </ActionForm>
  );
}

export function PasswordForm({ param, hasPassword }: { param: string; hasPassword: boolean }) {
  return (
    <ActionForm
      action={changeShopperPasswordAction.bind(null, param)}
      initial={start}
      submit={hasPassword ? "Change password" : "Set a password"}
      footer={<button type="button" className={quietButton} onClick={() => startTransition(() => logoutShopperEverywhereAction(param))}>Sign out on all devices</button>}
    >
      {hasPassword && <Field label="Current password" name="currentPassword" type="password" autoComplete="current-password" required maxLength={200} />}
      <NewPassword name="newPassword" label="New password" />
    </ActionForm>
  );
}

export function DeleteAccount({ param }: { param: string }) {
  const [asked, setAsked] = useState<{ error: string | null; devCode?: string } | null>(null);
  const [pending, begin] = useTransition();
  if (asked && !asked.error) {
    return (
      <ActionForm action={deleteShopperAccountAction.bind(null, param)} initial={start} submit="Delete my account for good">
        <p className="text-sm">We sent a code to your email. Enter it to delete your account.</p>
        <Code />
        {asked.devCode && <p className="text-xs">Test code: {asked.devCode}</p>}
      </ActionForm>
    );
  }
  return (
    <div className="space-y-3 text-sm">
      <p>Your name, email, phone, addresses, wishlist and bag are removed. Orders and invoices stay with the store, because tax law asks for them.</p>
      {asked?.error && <p role="alert">{asked.error}</p>}
      <button type="button" disabled={pending} className={quietButton} onClick={() => begin(async () => setAsked(await requestAccountDeletionAction(param)))}>Delete my account</button>
    </div>
  );
}

export type SavedAddress = { id: string; label: string; recipientName: string; phone: string; addressLine: string; addressLine2: string | null; landmark: string | null; city: string; state: string | null; pincode: string; isDefault: boolean };
const STATES = Object.values(INDIAN_STATE_CODES).filter((name, i, all) => all.indexOf(name) === i).sort((a, b) => a.localeCompare(b));

function AddressForm({ param, address, name, phone, onDone }: { param: string; address?: SavedAddress; name: string; phone: string; onDone: () => void }) {
  const stateId = useId();
  return (
    <ActionForm
      action={async (state: State, data) => {
        const result = await saveShopperAddressAction(param, address?.id ?? null, state, data);
        if (!result.error) onDone();
        return result;
      }}
      initial={start}
      submit="Save address"
      footer={<button type="button" className={quietButton} onClick={onDone}>Cancel</button>}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Name of the receiver" name="recipientName" autoComplete="name" required maxLength={120} defaultValue={address?.recipientName ?? name} />
        <Field label="Mobile number" name="phone" type="tel" autoComplete="tel" required defaultValue={address?.phone ?? phone} />
        <Field label="House number and street" name="addressLine" autoComplete="address-line1" required maxLength={300} defaultValue={address?.addressLine} className="sm:col-span-2" />
        <Field label="Flat, floor, area (optional)" name="addressLine2" autoComplete="address-line2" maxLength={200} defaultValue={address?.addressLine2 ?? ""} />
        <Field label="Landmark (optional)" name="landmark" maxLength={120} defaultValue={address?.landmark ?? ""} />
        <Field label="Pincode" name="pincode" inputMode="numeric" autoComplete="postal-code" pattern="[1-9][0-9]{5}" maxLength={6} required defaultValue={address?.pincode} />
        <Field label="City" name="city" autoComplete="address-level2" required maxLength={100} defaultValue={address?.city} />
        <div>
          <label htmlFor={stateId} className="mb-1 block text-sm">State</label>
          <select id={stateId} name="state" required autoComplete="address-level1" defaultValue={address?.state ?? ""} className="h-11 w-full rounded-(--r-corner,0.5rem) border border-current/30 bg-transparent px-3 text-base">
            <option value="" disabled>Choose...</option>
            {STATES.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>
        <Field label="Label" name="label" maxLength={40} placeholder="Home, Office" defaultValue={address?.label ?? "Home"} />
      </div>
      <label className="flex items-center gap-3 text-sm"><input type="checkbox" name="isDefault" defaultChecked={address?.isDefault} /> Use this address first</label>
    </ActionForm>
  );
}

export function AddressBook({ param, addresses, name, phone }: { param: string; addresses: SavedAddress[]; name: string; phone: string }) {
  const [editing, setEditing] = useState<string | null>(null);
  const [pending, begin] = useTransition();
  return (
    <div className="space-y-6">
      {addresses.length === 0 && editing === null && <p className="text-sm">No addresses saved yet.</p>}
      <ul className="grid gap-4 md:grid-cols-2">
        {addresses.map((a) => (
          <li key={a.id} className={clsx("border border-current/20 p-5 text-sm", editing === a.id && "md:col-span-2")}>
            {editing === a.id ? <AddressForm param={param} address={a} name={name} phone={phone} onDone={() => setEditing(null)} /> : (
              <>
                <p className="font-medium">{a.label}{a.isDefault && <span className="font-normal opacity-75"> (used first)</span>}</p>
                <address className="mt-2 not-italic leading-relaxed">
                  {a.recipientName}<br />{a.addressLine}{a.addressLine2 && <>, {a.addressLine2}</>}{a.landmark && <><br />Near {a.landmark}</>}<br />{a.city} {a.pincode}{a.state && <>, {a.state}</>}<br />{a.phone}
                </address>
                <p className="mt-2 flex flex-wrap gap-x-5">
                  <button type="button" className={quietButton} aria-label={`Edit address ${a.label}`} onClick={() => setEditing(a.id)}>Edit</button>
                  {!a.isDefault && <button type="button" className={quietButton} disabled={pending} aria-label={`Use address ${a.label} first`} onClick={() => begin(() => setDefaultShopperAddressAction(param, a.id))}>Use first</button>}
                  <button type="button" className={quietButton} disabled={pending} aria-label={`Delete address ${a.label}`} onClick={() => confirm(`Delete the address "${a.label}"?`) && begin(() => deleteShopperAddressAction(param, a.id))}>Delete</button>
                </p>
              </>
            )}
          </li>
        ))}
      </ul>
      {editing === "new" ? (
        <div className="border border-current/20 p-5"><AddressForm param={param} name={name} phone={phone} onDone={() => setEditing(null)} /></div>
      ) : addresses.length < 10 && <button type="button" className={accountButton} onClick={() => setEditing("new")}>Add an address</button>}
    </div>
  );
}
