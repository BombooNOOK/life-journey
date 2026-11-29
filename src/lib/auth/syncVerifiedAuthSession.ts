/**
 * Parallel client sync for Firebase verified session (AI-8.1b).
 *
 * Does NOT replace legacy /api/auth/session or lj_user_email cookies.
 * ID token travels only in Authorization: Bearer. No email/uid body.
 * Tokens are never logged.
 *
 * MISSION 01-B2: correlation id + client outcome evidence (uidMatch from
 * actual compare; never invent true).
 */

import {
  createVerifiedSessionCorrelationId,
  VERIFIED_SESSION_CORRELATION_HEADER,
} from "@/lib/auth/verifiedSessionObservability";
import {
  getVerifiedAuthSessionClientSyncAvailability,
  type VerifiedAuthSessionClientSyncAvailability,
} from "@/lib/auth/verifiedAuthSessionClientGate";

export type VerifiedAuthSessionClientState =
  | "disabled"
  | "unavailable"
  | "idle"
  | "syncing"
  | "verified"
  | "failed"
  | "cleared";

export type VerifiedAuthSessionUser = {
  uid: string;
  getIdToken: (forceRefresh?: boolean) => Promise<string>;
};

type FetchLike = typeof fetch;

export type VerifiedAuthSessionSyncDeps = {
  fetchImpl?: FetchLike;
  getAvailability?: () => VerifiedAuthSessionClientSyncAvailability;
  /** Test seam for correlation id generation. */
  createCorrelationId?: () => string;
};

const VERIFIED_SESSION_PATH = "/api/auth/session/verified";
const VERIFIED_SESSION_OUTCOME_PATH = "/api/auth/session/verified/outcome";

let sharedState: VerifiedAuthSessionClientState = "disabled";

export function getVerifiedAuthSessionClientState(): VerifiedAuthSessionClientState {
  return sharedState;
}

/** Test helper — reset module state between cases. */
export function resetVerifiedAuthSessionClientStateForTests(
  state: VerifiedAuthSessionClientState = "disabled",
): void {
  sharedState = state;
}

function setState(next: VerifiedAuthSessionClientState): void {
  sharedState = next;
}

type PostVerifiedResult =
  | { ok: true; correlationId: string | null; uidMatch: true }
  | {
      ok: false;
      correlationId: string | null;
      uidMatch: boolean | null;
      reason: "http" | "uid_mismatch" | "parse" | "network";
    };

export function createVerifiedAuthSessionSyncController(
  deps: VerifiedAuthSessionSyncDeps = {},
) {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const getAvailability =
    deps.getAvailability ?? (() => getVerifiedAuthSessionClientSyncAvailability());
  const createCorrelationId =
    deps.createCorrelationId ?? createVerifiedSessionCorrelationId;

  /** Monotonic generation — only the latest event may commit state. */
  let generation = 0;
  /** Serialize handlers so onIdTokenChanged bursts do not parallel-POST. */
  let chain: Promise<void> = Promise.resolve();

  async function reportClientOutcome(input: {
    correlationId: string | null;
    uidMatch: boolean | null;
    outcome: "verified" | "failed" | "uid_mismatch" | "cleared";
  }): Promise<void> {
    if (!input.correlationId) return;
    try {
      await fetchImpl(VERIFIED_SESSION_OUTCOME_PATH, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          correlationId: input.correlationId,
          uidMatch: input.uidMatch,
          outcome: input.outcome,
        }),
      });
    } catch {
      /* evidence must not break auth */
    }
  }

  /**
   * POST verified session and require response uid to match the Firebase user.
   * HTTP 200 alone is not enough — rejects stale/mismatched actor sessions (01-A2).
   */
  async function postVerifiedSession(
    idToken: string,
    expectedUid: string,
  ): Promise<PostVerifiedResult> {
    const correlationId = createCorrelationId();
    let res: Response;
    try {
      res = await fetchImpl(VERIFIED_SESSION_PATH, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${idToken}`,
          [VERIFIED_SESSION_CORRELATION_HEADER]: correlationId,
        },
        credentials: "same-origin",
      });
    } catch {
      return {
        ok: false,
        correlationId,
        uidMatch: null,
        reason: "network",
      };
    }

    const headerCorr =
      res.headers.get(VERIFIED_SESSION_CORRELATION_HEADER) ?? correlationId;

    if (!res.ok) {
      return {
        ok: false,
        correlationId: headerCorr,
        uidMatch: null,
        reason: "http",
      };
    }

    try {
      const data = (await res.json()) as {
        uid?: unknown;
        correlationId?: unknown;
      };
      const responseCorr =
        typeof data.correlationId === "string" ? data.correlationId : headerCorr;
      const uidMatch =
        typeof data.uid === "string" && data.uid === expectedUid;
      if (!uidMatch) {
        return {
          ok: false,
          correlationId: responseCorr,
          uidMatch: false,
          reason: "uid_mismatch",
        };
      }
      return { ok: true, correlationId: responseCorr, uidMatch: true };
    } catch {
      return {
        ok: false,
        correlationId: headerCorr,
        uidMatch: null,
        reason: "parse",
      };
    }
  }

  async function deleteVerifiedSession(
    correlationId?: string | null,
  ): Promise<{ ok: boolean; correlationId: string | null }> {
    const corr = correlationId ?? createCorrelationId();
    try {
      const res = await fetchImpl(VERIFIED_SESSION_PATH, {
        method: "DELETE",
        headers: {
          [VERIFIED_SESSION_CORRELATION_HEADER]: corr,
        },
        credentials: "same-origin",
      });
      const headerCorr =
        res.headers.get(VERIFIED_SESSION_CORRELATION_HEADER) ?? corr;
      return { ok: res.ok, correlationId: headerCorr };
    } catch {
      return { ok: false, correlationId: corr };
    }
  }

  async function runForUser(
    user: VerifiedAuthSessionUser | null,
    myGen: number,
  ): Promise<void> {
    // Superseded while queued — do not POST/DELETE for stale events.
    if (myGen !== generation) return;

    const availability = getAvailability();
    if (!availability.allowed) {
      setState(availability.reason);
      return;
    }

    if (!user) {
      setState("syncing");
      const cleared = await deleteVerifiedSession();
      if (myGen !== generation) return;
      await reportClientOutcome({
        correlationId: cleared.correlationId,
        uidMatch: null,
        outcome: cleared.ok ? "cleared" : "failed",
      });
      if (myGen !== generation) return;
      setState(cleared.ok ? "cleared" : "failed");
      return;
    }

    setState("syncing");
    let idToken: string;
    try {
      idToken = await user.getIdToken();
    } catch {
      if (myGen !== generation) return;
      setState("failed");
      return;
    }
    if (myGen !== generation) return;
    if (!idToken) {
      setState("failed");
      return;
    }

    let result: PostVerifiedResult;
    try {
      result = await postVerifiedSession(idToken, user.uid);
    } catch {
      result = {
        ok: false,
        correlationId: null,
        uidMatch: null,
        reason: "network",
      };
    }
    if (myGen !== generation) return;
    if (!result.ok) {
      // Fail closed: do not leave a previous actor's lj_session in place.
      try {
        await deleteVerifiedSession(result.correlationId);
      } catch {
        /* observable failed state below */
      }
      if (myGen !== generation) return;
      await reportClientOutcome({
        correlationId: result.correlationId,
        uidMatch: result.uidMatch,
        outcome: result.reason === "uid_mismatch" ? "uid_mismatch" : "failed",
      });
      if (myGen !== generation) return;
      setState("failed");
      return;
    }

    // Fact 4 (01-B3): follow-up GET must show authenticated session usable.
    // Client uidMatch alone is not treated as server auth success.
    let sessionUsable = false;
    try {
      const probe = await fetchImpl(VERIFIED_SESSION_PATH, {
        method: "GET",
        headers: result.correlationId
          ? { [VERIFIED_SESSION_CORRELATION_HEADER]: result.correlationId }
          : {},
        credentials: "same-origin",
      });
      if (probe.ok) {
        const probeBody = (await probe.json()) as { authenticated?: unknown };
        sessionUsable = probeBody.authenticated === true;
      }
    } catch {
      sessionUsable = false;
    }
    if (myGen !== generation) return;

    if (!sessionUsable) {
      try {
        await deleteVerifiedSession(result.correlationId);
      } catch {
        /* fail closed below */
      }
      if (myGen !== generation) return;
      await reportClientOutcome({
        correlationId: result.correlationId,
        uidMatch: true,
        outcome: "failed",
      });
      if (myGen !== generation) return;
      setState("failed");
      return;
    }

    await reportClientOutcome({
      correlationId: result.correlationId,
      uidMatch: true,
      outcome: "verified",
    });
    if (myGen !== generation) return;
    setState("verified");
  }

  /**
   * Handle Firebase auth / ID-token events.
   * Queued serially; superseded generations do not POST and do not commit success.
   */
  function handleAuthUser(user: VerifiedAuthSessionUser | null): Promise<void> {
    const myGen = ++generation;
    const job = chain.then(() => runForUser(user, myGen));
    chain = job.then(
      () => undefined,
      () => undefined,
    );
    return job;
  }

  /**
   * Best-effort clear that must not block legacy logout.
   * Failure → state "failed" (not silent success).
   */
  function clearAfterLegacySignOut(): Promise<void> {
    return handleAuthUser(null);
  }

  return {
    handleAuthUser,
    clearAfterLegacySignOut,
    getState: () => sharedState,
  };
}

/** Module singleton used by FirebaseAuthProvider. */
let singleton: ReturnType<typeof createVerifiedAuthSessionSyncController> | null =
  null;

export function getVerifiedAuthSessionSyncController(
  deps?: VerifiedAuthSessionSyncDeps,
): ReturnType<typeof createVerifiedAuthSessionSyncController> {
  if (deps) {
    return createVerifiedAuthSessionSyncController(deps);
  }
  if (!singleton) {
    singleton = createVerifiedAuthSessionSyncController();
  }
  return singleton;
}

/** Test helper — drop singleton. */
export function resetVerifiedAuthSessionSyncControllerForTests(): void {
  singleton = null;
  resetVerifiedAuthSessionClientStateForTests("disabled");
}
