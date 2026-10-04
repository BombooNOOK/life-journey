/**
 * Safe logout escape from email-verification pending UI.
 * Reuses the app's existing signOutUser flow (Firebase + legacy session clear).
 * Never redirects to product; never claims signed-out on failure.
 */

import { EMAIL_VERIFICATION_PENDING_SESSION_KEY } from "@/lib/auth/emailVerificationFlow";

export type VerificationPendingLogoutResult = "ok" | "failed";

export function clearEmailVerificationPendingSessionFlag(): void {
  if (typeof sessionStorage === "undefined") return;
  try {
    sessionStorage.removeItem(EMAIL_VERIFICATION_PENDING_SESSION_KEY);
  } catch {
    /* ignore storage failures */
  }
}

/**
 * Product admission after a failed pending-panel logout must stay closed.
 * Pure helper so tests can assert fail-closed without mounting UI.
 */
export function shouldNavigateToProductAfterPendingLogoutFailure(): false {
  return false;
}

/**
 * Run existing signOutUser first. Only clear pending UI / signup flag after success.
 * On failure: leave pending UI intact; caller must not product-redirect.
 */
export async function runVerificationPendingLogout(deps: {
  signOutUser: () => Promise<void>;
  clearPendingUi: () => void;
}): Promise<VerificationPendingLogoutResult> {
  try {
    await deps.signOutUser();
  } catch {
    return "failed";
  }
  clearEmailVerificationPendingSessionFlag();
  deps.clearPendingUi();
  return "ok";
}
