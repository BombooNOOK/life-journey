/**
 * MISSION 01-A — Gate product navigation until verified session sync succeeds
 * when the client verified-auth flag allows sync.
 *
 * Flag OFF / Capacitor local-assets: skip (legacy Mode A / unavailable).
 * Does not perform identity-binding. Does not mint sessions itself — uses
 * the existing syncVerifiedAuthSession controller (POST /api/auth/session/verified).
 */

import {
  getVerifiedAuthSessionSyncController,
  type VerifiedAuthSessionSyncDeps,
  type VerifiedAuthSessionUser,
} from "@/lib/auth/syncVerifiedAuthSession";
import {
  getVerifiedAuthSessionClientSyncAvailability,
  type VerifiedAuthSessionClientSyncAvailability,
} from "@/lib/auth/verifiedAuthSessionClientGate";

export type EnsureVerifiedSessionBeforeProductNavResult =
  | { ok: true; mode: "skipped_flag_off" | "skipped_unavailable" | "verified" }
  | { ok: false; mode: "failed" };

export type EnsureVerifiedSessionBeforeProductNavDeps = {
  getAvailability?: () => VerifiedAuthSessionClientSyncAvailability;
  syncDeps?: VerifiedAuthSessionSyncDeps;
  /**
   * Optional override of the sync controller (tests).
   * When omitted, uses the module singleton with optional syncDeps.
   */
  getController?: () => ReturnType<typeof getVerifiedAuthSessionSyncController>;
};

/**
 * Await verified-session synchronization before navigating to product surfaces.
 *
 * @returns ok:true when navigation is allowed; ok:false when sync failed
 *   (caller must stay on a safe surface — do not use legacy cookies alone).
 */
export async function ensureVerifiedSessionBeforeProductNavigation(
  user: VerifiedAuthSessionUser | null | undefined,
  deps: EnsureVerifiedSessionBeforeProductNavDeps = {},
): Promise<EnsureVerifiedSessionBeforeProductNavResult> {
  const getAvailability =
    deps.getAvailability ??
    (() => getVerifiedAuthSessionClientSyncAvailability());
  const availability = getAvailability();
  if (!availability.allowed) {
    return {
      ok: true,
      mode:
        availability.reason === "disabled"
          ? "skipped_flag_off"
          : "skipped_unavailable",
    };
  }

  if (!user?.uid || typeof user.getIdToken !== "function") {
    return { ok: false, mode: "failed" };
  }

  const controller =
    deps.getController?.() ??
    getVerifiedAuthSessionSyncController(deps.syncDeps);

  try {
    // Wait for concurrent onIdTokenChanged generations to settle so a
    // superseded CTA sync does not fail-closed while a newer sync succeeds.
    const ok = await controller.ensureVerifiedForProductEntry(user);
    return ok
      ? { ok: true, mode: "verified" }
      : { ok: false, mode: "failed" };
  } catch {
    return { ok: false, mode: "failed" };
  }
}

/** User-facing copy when verified-session sync fails before product entry. */
export const VERIFIED_SESSION_SYNC_FAILED_MESSAGE =
  "本人確認の完了処理に失敗しました。時間をおいてから、もう一度お試しください。";
