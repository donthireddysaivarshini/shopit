import { getSupportEmail } from "@/lib/hosts";

/**
 * Platform emails to merchants and staff. Texts live in code (ADR-024); store emails to shoppers
 * follow in Phase 12. `secrets` holds codes and links: they are never logged or stored readable.
 */
export type PlatformEmail =
  | { type: "VERIFY_EMAIL"; vars: Record<string, never>; secrets: { code: string } }
  | { type: "ACCOUNT_EXISTS"; vars: { loginUrl: string; resetUrl: string }; secrets?: undefined }
  | { type: "ACCOUNT_LOCKED"; vars: { resetUrl: string }; secrets?: undefined }
  | { type: "PASSWORD_RESET"; vars: Record<string, never>; secrets: { resetUrl: string } }
  | { type: "PASSWORD_CHANGED"; vars: { resetUrl: string }; secrets?: undefined }
  | { type: "EMAIL_CHANGE_CODE"; vars: Record<string, never>; secrets: { code: string } }
  | { type: "EMAIL_CHANGED"; vars: { newEmail: string }; secrets?: undefined }
  | { type: "STAFF_INVITE"; vars: { storeName: string; role: string }; secrets: { inviteUrl: string } }
  | { type: "STORE_CLOSED"; vars: { storeName: string; purgeOn: string }; secrets?: undefined }
  | { type: "MERCHANT_KEYS_REFUSED"; vars: { storeName: string; provider: string; url: string }; secrets?: undefined }
  | { type: "MERCHANT_SURPLUS_PAYMENT"; vars: { storeName: string; orderNumber: string; url: string }; secrets?: undefined }
  | { type: "DOMAIN_LIVE" | "DOMAIN_BROKEN" | "DOMAIN_MOVED"; vars: { storeName: string; domain: string; address: string; url: string }; secrets?: undefined }
  // About the plan at Shopit.
  | { type: "PLAN_TRIAL_ENDING" | "PLAN_TRIAL_ENDED" | "PLAN_PAID" | "PLAN_PAYMENT_FAILED" | "PLAN_STORE_PAUSED" | "PLAN_CANCELLED"; vars: { storeName: string; url: string; date: string; amount: string; planName: string }; secrets?: undefined }
  // To shoppers, in the name of the store.
  | { type: "SHOPPER_CODE"; vars: { storeName: string; reason: "register" | "login" | "reset" | "delete" }; secrets: { code: string } }
  | { type: "SHOPPER_HAS_ACCOUNT"; vars: { storeName: string; loginUrl: string; resetUrl: string }; secrets?: undefined }
  | { type: "SHOPPER_LOCKED"; vars: { storeName: string; resetUrl: string }; secrets?: undefined }
  | { type: "SHOPPER_ORDER_LINK"; vars: { storeName: string; orderNumber: string }; secrets: { orderUrl: string } }
  | { type: "SHOPPER_PASSWORD_CHANGED"; vars: { storeName: string; resetUrl: string }; secrets?: undefined };

type Rendered = { subject: string; text: string; /** Shown as the sender instead of Shopit. */ fromName?: string };

const IGNORE = "If this was not you, you can ignore this email.";

export function renderPlatformEmail(type: string, data: Record<string, string>): Rendered {
  const lines = (...parts: string[]) => parts.join("\n");
  switch (type as PlatformEmail["type"]) {
    case "VERIFY_EMAIL":
      return {
        subject: `${data.code} is your Shopit code`,
        text: lines("Welcome to Shopit.", "", `Your code: ${data.code}`, "", "It works for 10 minutes. Never share it.", IGNORE),
      };
    case "ACCOUNT_EXISTS":
      return {
        subject: "You already have a Shopit account",
        text: lines(
          "Someone tried to create a Shopit account with this email address, which already has one.",
          "",
          `Log in: ${data.loginUrl}`,
          `Forgot your password? ${data.resetUrl}`,
          "",
          IGNORE
        ),
      };
    case "ACCOUNT_LOCKED":
      return {
        subject: "Your Shopit account is locked for 15 minutes",
        text: lines(
          "There were 5 wrong password attempts, so we locked your account for 15 minutes.",
          "",
          `If this was not you, set a new password: ${data.resetUrl}`
        ),
      };
    case "PASSWORD_RESET":
      return {
        subject: "Reset your Shopit password",
        text: lines(`Set a new password: ${data.resetUrl}`, "", "The link works once, for 30 minutes.", IGNORE),
      };
    case "PASSWORD_CHANGED":
      return {
        subject: "Your Shopit password was changed",
        text: lines(
          "Your password was changed and all other devices were signed out.",
          "",
          `If this was not you, set a new password now: ${data.resetUrl}`,
          `Or write to us: ${getSupportEmail()}`
        ),
      };
    case "EMAIL_CHANGE_CODE":
      return {
        subject: `${data.code} confirms your new email`,
        text: lines(`Your code: ${data.code}`, "", "Enter it in Shopit to use this address for your account.", "It works for 10 minutes.", IGNORE),
      };
    case "EMAIL_CHANGED":
      return {
        subject: "The email of your Shopit account was changed",
        text: lines(
          `Your account now uses ${data.newEmail}. This old address no longer works for login.`,
          "",
          `If this was not you, write to us now: ${getSupportEmail()}`
        ),
      };
    case "STAFF_INVITE":
      return {
        subject: `You are invited to ${data.storeName} on Shopit`,
        text: lines(
          `You are invited to help run ${data.storeName} as ${data.role}.`,
          "",
          `Accept: ${data.inviteUrl}`,
          "",
          "The link works once, for 7 days. Log in or sign up with this email address.",
          "If you did not expect this, you can ignore this email."
        ),
      };
    case "STORE_CLOSED":
      return {
        subject: `${data.storeName} is closed`,
        text: lines(
          `${data.storeName} is closed. Shoppers can no longer open it.`,
          "",
          `Its data is kept until ${data.purgeOn}. Until then you can reopen the store in its settings.`
        ),
      };
    case "SHOPPER_CODE": {
      const use = { register: "Enter it to finish your account.", login: "Enter it to sign in.", reset: "Enter it to choose a new password.", delete: "Enter it to delete your account." }[data.reason];
      return {
        fromName: data.storeName,
        subject: `${data.code} is your ${data.storeName} code`,
        text: lines(`Your code for ${data.storeName}: ${data.code}`, "", use ?? "", "It works for 10 minutes. Never share it.", IGNORE),
      };
    }
    case "SHOPPER_HAS_ACCOUNT":
      return {
        fromName: data.storeName,
        subject: `You already have an account at ${data.storeName}`,
        text: lines(`Someone tried to create an account at ${data.storeName} with this email address, which already has one.`, "", `Sign in: ${data.loginUrl}`, `Forgot your password? ${data.resetUrl}`, "", IGNORE),
      };
    case "MERCHANT_KEYS_REFUSED":
      return {
        subject: `${data.storeName}: ${data.provider} refused your keys`,
        text: lines(`${data.provider} refused the keys of ${data.storeName}. Shoppers cannot choose this way to pay until it works again.`, "", `Check the keys: ${data.url}`),
      };
    case "DOMAIN_LIVE":
      return { subject: `${data.domain} is live`, text: lines(`${data.storeName} can now be reached at https://${data.domain}, with a secure connection.`, "", `Your domains: ${data.url}`) };
    case "DOMAIN_BROKEN":
      return { subject: `${data.domain} no longer leads to your shop`, text: lines(`The DNS records of ${data.domain} have changed or the domain has expired.`, `${data.storeName} stays open at ${data.address}.`, "", `See what to correct: ${data.url}`) };
    case "DOMAIN_MOVED":
      return { subject: `${data.domain} was connected to another shop`, text: lines(`Somebody who controls the DNS records of ${data.domain} connected it to another shop on Shopit.`, `${data.storeName} is open at ${data.address}. If this was not you, check who can change your domain, and answer this email.`) };
    case "PLAN_TRIAL_ENDING":
      return { subject: `Your free trial of ${data.storeName} ends on ${data.date}`, text: lines(`The free trial of ${data.storeName} ends on ${data.date}.`, "Choose a plan before that day and your shop stays open without a break. You pay nothing before the trial is over.", "", `Choose a plan: ${data.url}`) };
    case "PLAN_TRIAL_ENDED":
      return { subject: `${data.storeName} is paused`, text: lines(`The free trial of ${data.storeName} has ended, so shoppers see a "temporarily closed" page.`, "Your products, orders and design are kept. The shop opens again within a minute after you choose a plan.", "", `Choose a plan: ${data.url}`) };
    case "PLAN_PAID":
      return { subject: `Payment received: ${data.amount} for ${data.storeName}`, text: lines(`We received ${data.amount} for the ${data.planName} plan of ${data.storeName}. It is paid until ${data.date}.`, "", `Your invoice: ${data.url}`) };
    case "PLAN_PAYMENT_FAILED":
      return { subject: `The payment for ${data.storeName} did not work`, text: lines(`We could not take the payment for the plan of ${data.storeName}. Your shop stays open until ${data.date}.`, "The payment is tried again by itself. If your card or account has changed, choose the plan again and pay with the new one.", "", `Open your plan: ${data.url}`) };
    case "PLAN_STORE_PAUSED":
      return { subject: `${data.storeName} is paused`, text: lines(`The plan of ${data.storeName} is not paid, so shoppers see a "temporarily closed" page.`, "Nothing is deleted. The shop opens again within a minute after the payment.", "", `Pay now: ${data.url}`) };
    case "PLAN_CANCELLED":
      return { subject: `Your plan for ${data.storeName} is cancelled`, text: lines(`The plan of ${data.storeName} is cancelled${data.date ? ` and runs until ${data.date}` : ""}. Nothing more is charged.`, "You can choose a plan again at any time.", "", `Open your plan: ${data.url}`) };
    case "MERCHANT_SURPLUS_PAYMENT":
      return {
        subject: `${data.storeName}: send back a payment for order ${data.orderNumber}`,
        text: lines(`A payment arrived for order ${data.orderNumber} after the order was closed or paid already.`, "The order did not change. Please send this money back to the customer.", "", `Open the order: ${data.url}`),
      };
    case "SHOPPER_ORDER_LINK":
      return {
        fromName: data.storeName,
        subject: `Your order ${data.orderNumber} at ${data.storeName}`,
        text: lines(`Open your order ${data.orderNumber}: ${data.orderUrl}`, "", "This private link shows your address and lets you ask for a return. Do not share it.", IGNORE),
      };
    case "SHOPPER_LOCKED":
      return {
        fromName: data.storeName,
        subject: `Your ${data.storeName} account is locked for 15 minutes`,
        text: lines("There were 5 wrong password attempts, so sign-in with a password is locked for 15 minutes.", "", `If this was not you, choose a new password: ${data.resetUrl}`),
      };
    case "SHOPPER_PASSWORD_CHANGED":
      return {
        fromName: data.storeName,
        subject: `Your ${data.storeName} password was changed`,
        text: lines("Your password was changed and all other devices were signed out.", "", `If this was not you, choose a new password now: ${data.resetUrl}`),
      };
  }
  throw new Error(`Unknown email type: ${type}`);
}
