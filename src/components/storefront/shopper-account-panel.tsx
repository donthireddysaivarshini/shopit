"use client";

import { useActionState, useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  sendShopperOtpAction,
  verifyShopperOtpAction,
  logoutShopperAction,
  updateShopperProfileAction,
  saveShopperAddressAction,
  setDefaultShopperAddressAction,
  deleteShopperAddressAction,
  type ShopperOtpSendState,
  type ShopperOtpVerifyState,
  type ShopperFormState,
} from "@/lib/actions/shopper-actions";
import { formatPaise } from "@/lib/money";
import { storefrontPath } from "@/lib/storefront-url";
import { StatusBadge } from "@/components/dashboard/status-badge";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";

export type ShopperAccountViewData = {
  id: string;
  phone: string;
  name: string | null;
  email: string | null;
  addresses: Array<{
    id: string;
    label: string;
    recipientName: string;
    phone: string;
    addressLine: string;
    city: string;
    state: string | null;
    pincode: string;
    isDefault: boolean;
  }>;
  orders: Array<{
    id: string;
    orderNumber: string;
    status: string;
    totalInPaise: number;
    createdAt: string;
    itemCount: number;
  }>;
};

const initialSend: ShopperOtpSendState = { error: null, sent: false, phone: "" };
const initialVerify: ShopperOtpVerifyState = { error: null, verified: false };
const initialForm: ShopperFormState = { error: null, success: null };

export function ShopperAccountPanel({
  storeId,
  subdomainParam,
  shopper,
}: {
  storeId: string;
  subdomainParam: string;
  shopper: ShopperAccountViewData | null;
}) {
  const router = useRouter();
  const [sendState, sendAction, sending] = useActionState(sendShopperOtpAction.bind(null, storeId), initialSend);
  const [verifyState, verifyAction, verifying] = useActionState(
    verifyShopperOtpAction.bind(null, storeId, subdomainParam),
    initialVerify
  );
  const [profileState, profileAction, savingProfile] = useActionState(
    updateShopperProfileAction.bind(null, storeId, subdomainParam),
    initialForm
  );
  const [addressState, addressAction, savingAddress] = useActionState(
    saveShopperAddressAction.bind(null, storeId, subdomainParam),
    initialForm
  );
  const [showAddressForm, setShowAddressForm] = useState(false);
  const [pendingAction, startTransition] = useTransition();

  useEffect(() => {
    if (verifyState.verified) {
      router.refresh();
    }
  }, [verifyState.verified, router]);

  if (!shopper) {
    return (
      <div className="mx-auto max-w-md rounded-2xl border border-current/15 bg-white p-6 text-neutral-900 shadow-sm">
        <h1 className="text-xl font-bold">Sign in to your account</h1>
        <p className="mt-1 text-sm text-neutral-500">
          Use your mobile number to view orders, save addresses, and sync your cart across devices.
        </p>

        {!sendState.sent ? (
          <form action={sendAction} className="mt-5 space-y-4">
            <div>
              <Label htmlFor="shopper-phone">Mobile number</Label>
              <Input
                id="shopper-phone"
                name="phone"
                type="tel"
                placeholder="9876543210"
                defaultValue={sendState.phone}
                required
                className="bg-white text-neutral-900"
              />
            </div>
            {sendState.error && <p className="text-sm text-neutral-900">{sendState.error}</p>}
            <Button type="submit" disabled={sending} className="w-full">
              {sending ? "Sending OTP..." : "Send OTP"}
            </Button>
          </form>
        ) : (
          <form action={verifyAction} className="mt-5 space-y-4">
            <input type="hidden" name="phone" value={sendState.phone} />
            <p className="text-sm text-neutral-600">
              We sent a 6-digit verification code to <span className="font-semibold">{sendState.phone}</span>.
            </p>
            {sendState.devCode && (
              <div className="rounded-lg border border-neutral-300 bg-neutral-50 px-3 py-2 text-xs text-neutral-900">
                Dev OTP code: <span className="font-mono font-bold">{sendState.devCode}</span>
              </div>
            )}
            <div>
              <Label htmlFor="shopper-otp">6-digit OTP</Label>
              <Input
                id="shopper-otp"
                name="code"
                inputMode="numeric"
                pattern="[0-9]{6}"
                maxLength={6}
                placeholder="123456"
                required
                className="bg-white font-mono tracking-widest text-neutral-900"
              />
            </div>
            {verifyState.error && <p className="text-sm text-neutral-900">{verifyState.error}</p>}
            <Button type="submit" disabled={verifying} className="w-full">
              {verifying ? "Verifying..." : "Verify & Sign in"}
            </Button>
          </form>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">{shopper.name ? `Hi, ${shopper.name}` : "Your account"}</h1>
          <p className="text-sm opacity-70">{shopper.phone}</p>
        </div>
        <Button
          type="button"
          variant="secondary"
          disabled={pendingAction}
          onClick={() => {
            startTransition(async () => {
              await logoutShopperAction(storeId, subdomainParam);
              router.refresh();
            });
          }}
        >
          Sign out
        </Button>
      </div>

      {/* Profile */}
      <section className="rounded-2xl border border-current/15 bg-white p-6 text-neutral-900">
        <h2 className="mb-4 text-base font-bold">Profile</h2>
        <form action={profileAction} className="grid max-w-lg gap-4 sm:grid-cols-2">
          <div>
            <Label htmlFor="profile-name">Full name</Label>
            <Input id="profile-name" name="name" defaultValue={shopper.name ?? ""} required />
          </div>
          <div>
            <Label htmlFor="profile-email">Email</Label>
            <Input id="profile-email" name="email" type="email" defaultValue={shopper.email ?? ""} />
          </div>
          <div className="sm:col-span-2 flex items-center gap-3">
            <Button type="submit" disabled={savingProfile}>
              {savingProfile ? "Saving..." : "Save profile"}
            </Button>
            {profileState.success && <span className="text-sm text-neutral-900">{profileState.success}</span>}
            {profileState.error && <span className="text-sm text-neutral-900">{profileState.error}</span>}
          </div>
        </form>
      </section>

      {/* Saved Addresses */}
      <section className="rounded-2xl border border-current/15 bg-white p-6 text-neutral-900">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-base font-bold">Saved addresses</h2>
          <Button type="button" variant="secondary" onClick={() => setShowAddressForm((v) => !v)}>
            {showAddressForm ? "Close" : "Add address"}
          </Button>
        </div>

        {showAddressForm && (
          <form action={addressAction} className="mb-6 grid max-w-xl gap-3 rounded-xl border border-neutral-200 bg-neutral-50 p-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="addr-label">Label</Label>
              <Input id="addr-label" name="label" defaultValue="Home" required />
            </div>
            <div>
              <Label htmlFor="addr-name">Recipient name</Label>
              <Input id="addr-name" name="recipientName" defaultValue={shopper.name ?? ""} required />
            </div>
            <div>
              <Label htmlFor="addr-phone">Phone</Label>
              <Input id="addr-phone" name="phone" defaultValue={shopper.phone} required />
            </div>
            <div>
              <Label htmlFor="addr-pincode">Pincode</Label>
              <Input id="addr-pincode" name="pincode" pattern="[0-9]{6}" maxLength={6} required />
            </div>
            <div className="sm:col-span-2">
              <Label htmlFor="addr-line">Address line</Label>
              <Input id="addr-line" name="addressLine" required />
            </div>
            <div>
              <Label htmlFor="addr-city">City</Label>
              <Input id="addr-city" name="city" required />
            </div>
            <div>
              <Label htmlFor="addr-state">State (optional)</Label>
              <Input id="addr-state" name="state" />
            </div>
            <label className="sm:col-span-2 flex items-center gap-2 text-sm">
              <input type="checkbox" name="isDefault" className="h-4 w-4 rounded border-neutral-300" />
              Set as default address
            </label>
            <div className="sm:col-span-2 flex items-center gap-3">
              <Button type="submit" disabled={savingAddress}>
                {savingAddress ? "Saving..." : "Save address"}
              </Button>
              {addressState.success && <span className="text-sm text-neutral-900">{addressState.success}</span>}
              {addressState.error && <span className="text-sm text-neutral-900">{addressState.error}</span>}
            </div>
          </form>
        )}

        {shopper.addresses.length === 0 ? (
          <p className="text-sm text-neutral-500">No saved addresses yet.</p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {shopper.addresses.map((addr) => (
              <div key={addr.id} className="rounded-xl border border-neutral-200 p-4 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold">{addr.label}</span>
                  {addr.isDefault && (
                    <span className="rounded-full bg-neutral-50 px-2 py-0.5 text-[11px] font-semibold text-neutral-900">
                      Default
                    </span>
                  )}
                </div>
                <p className="mt-1 font-medium">{addr.recipientName}</p>
                <p className="text-neutral-600">
                  {addr.addressLine}, {addr.city}
                  {addr.state ? `, ${addr.state}` : ""} — {addr.pincode}
                </p>
                <p className="text-xs text-neutral-500">{addr.phone}</p>
                <div className="mt-3 flex gap-3 text-xs font-semibold">
                  {!addr.isDefault && (
                    <button
                      type="button"
                      disabled={pendingAction}
                      onClick={() => {
                        startTransition(async () => {
                          await setDefaultShopperAddressAction(storeId, subdomainParam, addr.id);
                          router.refresh();
                        });
                      }}
                      className="text-brand-700 hover:underline"
                    >
                      Make default
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={pendingAction}
                    onClick={() => {
                      startTransition(async () => {
                        await deleteShopperAddressAction(storeId, subdomainParam, addr.id);
                        router.refresh();
                      });
                    }}
                    className="text-neutral-900 hover:underline"
                  >
                    Delete
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Order History */}
      <section className="rounded-2xl border border-current/15 bg-white p-6 text-neutral-900">
        <h2 className="mb-4 text-base font-bold">Order history</h2>
        {shopper.orders.length === 0 ? (
          <p className="text-sm text-neutral-500">You haven&apos;t placed any orders yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-neutral-200 text-xs uppercase text-neutral-500">
                <tr>
                  <th className="py-2 pr-4">Order</th>
                  <th className="py-2 pr-4">Date</th>
                  <th className="py-2 pr-4">Items</th>
                  <th className="py-2 pr-4">Total</th>
                  <th className="py-2 pr-4">Status</th>
                  <th className="py-2" />
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {shopper.orders.map((order) => (
                  <tr key={order.id}>
                    <td className="py-3 pr-4 font-mono text-xs">{order.orderNumber}</td>
                    <td className="py-3 pr-4 text-neutral-600">
                      {new Date(order.createdAt).toLocaleDateString("en-IN")}
                    </td>
                    <td className="py-3 pr-4">{order.itemCount}</td>
                    <td className="py-3 pr-4 font-semibold">{formatPaise(order.totalInPaise)}</td>
                    <td className="py-3 pr-4">
                      <StatusBadge status={order.status} />
                    </td>
                    <td className="py-3 text-right">
                      <Link
                        href={storefrontPath(subdomainParam, `/order/${order.id}/confirmation`)}
                        className="text-xs font-semibold text-brand-700 hover:underline"
                      >
                        View
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
