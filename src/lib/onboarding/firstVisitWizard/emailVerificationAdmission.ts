/**
 * First-visit admission for email verification (client-side, pure).
 * Does not change send/check/resend semantics — only routing / POST gates.
 */

import { shouldSkipVerifiedAuthCompletion } from "@/lib/auth/emailVerificationFlow";

export type FirstVisitAuthUserLike = {
  emailVerified: boolean;
  providerData?: Array<{ providerId: string } | null> | null;
} | null;

/** Unverified email/password users must not enter resident onboarding. */
export function isUnverifiedPasswordUser(user: FirstVisitAuthUserLike): boolean {
  return shouldSkipVerifiedAuthCompletion(user);
}

export type FirstVisitRegisterAdmission =
  | "loading"
  | "show_register_ui"
  | "show_verification_pending"
  | "redirect_ready";

/**
 * /guide/first/register reload / first paint admission.
 * Never treats unresolved auth as verified / ready for resident-card.
 */
export function resolveFirstVisitRegisterAdmission(input: {
  authLoading: boolean;
  user: FirstVisitAuthUserLike;
  /** Signed-in with email (Firebase user present with email). */
  isLoggedIn: boolean;
}): FirstVisitRegisterAdmission {
  if (input.authLoading) return "loading";
  if (isUnverifiedPasswordUser(input.user)) return "show_verification_pending";
  if (input.isLoggedIn) return "redirect_ready";
  return "show_register_ui";
}

export type ResidentCardAdmission =
  | "loading"
  | "allow_onboarding"
  | "block_unverified_password"
  | "await_auth"
  | "redirect_login";

/**
 * /guide/first/resident-card admission (defense in depth).
 */
export function resolveResidentCardAdmission(input: {
  authLoading: boolean;
  authSettling: boolean;
  user: FirstVisitAuthUserLike;
  isLoggedIn: boolean;
  hasRegisterHandoff: boolean;
}): ResidentCardAdmission {
  if (input.authLoading) return "loading";
  if (isUnverifiedPasswordUser(input.user)) return "block_unverified_password";
  if (input.isLoggedIn) return "allow_onboarding";
  if (input.authSettling || input.hasRegisterHandoff) return "await_auth";
  return "redirect_login";
}

/**
 * Client-side gate for auto POST /api/viewer/forest-resident-card.
 * Server fail-closed remains authoritative; this only prevents the attempt.
 */
export function shouldAutoPostForestResidentCard(input: {
  authLoading: boolean;
  user: FirstVisitAuthUserLike;
  isLoggedIn: boolean;
}): boolean {
  if (input.authLoading) return false;
  if (!input.isLoggedIn) return false;
  if (isUnverifiedPasswordUser(input.user)) return false;
  return true;
}

/**
 * Restore verification-pending UI from Firebase user on first-visit surfaces,
 * without requiring sessionStorage alone.
 */
export function shouldRestoreEmailVerificationPendingUi(input: {
  authLoading: boolean;
  user: FirstVisitAuthUserLike;
  isFirstVisitSurface: boolean;
  sessionPendingFlag: boolean;
}): boolean {
  if (input.authLoading) return false;
  if (!input.user) return false;
  if (input.user.emailVerified) return false;
  if (input.isFirstVisitSurface && isUnverifiedPasswordUser(input.user)) {
    return true;
  }
  return input.sessionPendingFlag && isUnverifiedPasswordUser(input.user);
}
