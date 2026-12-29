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
  | { type: "STORE_CLOSED"; vars: { storeName: string; purgeOn: string }; secrets?: undefined };

type Rendered = { subject: string; text: string };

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
  }
  throw new Error(`Unknown email type: ${type}`);
}
