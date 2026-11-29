/**
 * MISSION 01-B2 — Safe verified-session runtime evidence.
 *
 * Server proves: token verification outcome, cookie apply/clear, reason codes.
 * Client proves: response uid === Firebase uid (reported via outcome endpoint).
 *
 * Never logs raw email / UID / token / cookie / session secret.
 */

import { randomUUID } from "crypto";

export const VERIFIED_SESSION_EVIDENCE_EVENT = "verified_session_evidence" as const;
export const VERIFIED_SESSION_CORRELATION_HEADER = "x-ljd-correlation-id" as const;

export type VerifiedSessionEvidenceSource = "server" | "client";

export type VerifiedSessionEvidenceOutcome =
  | "created"
  | "authenticated"
  | "unauthenticated"
  | "verified"
  | "cleared"
  | "failed"
  | "uid_mismatch"
  | "disabled"
  | "missing_bearer";

export type VerifiedSessionEvidenceEvent = {
  event: typeof VERIFIED_SESSION_EVIDENCE_EVENT;
  ts: string;
  source: VerifiedSessionEvidenceSource;
  outcome: VerifiedSessionEvidenceOutcome;
  /** Actual compare result when known; never invent true. */
  uidMatch: boolean | null;
  verifiedClaim: boolean | null;
  reasonCode: string | null;
  correlationId: string | null;
  deploymentSha: string | null;
};

export type EmitVerifiedSessionEvidenceInput = {
  source: VerifiedSessionEvidenceSource;
  outcome: VerifiedSessionEvidenceOutcome;
  uidMatch?: boolean | null;
  verifiedClaim?: boolean | null;
  reasonCode?: string | null;
  correlationId?: string | null;
};

export type VerifiedSessionEvidenceDeps = {
  env?: NodeJS.ProcessEnv;
  log?: (event: VerifiedSessionEvidenceEvent) => void;
  now?: () => Date;
};

const CORRELATION_ID_RE = /^[a-zA-Z0-9_-]{8,64}$/;

export function normalizeVerifiedSessionCorrelationId(
  raw: string | null | undefined,
): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!CORRELATION_ID_RE.test(trimmed)) return null;
  return trimmed;
}

export function createVerifiedSessionCorrelationId(
  makeId: () => string = () => randomUUID(),
): string {
  return makeId().replace(/-/g, "").slice(0, 32);
}

export function emitVerifiedSessionEvidence(
  input: EmitVerifiedSessionEvidenceInput,
  deps: VerifiedSessionEvidenceDeps = {},
): VerifiedSessionEvidenceEvent {
  const env = deps.env ?? process.env;
  const now = deps.now ?? (() => new Date());
  const log =
    deps.log ??
    ((event: VerifiedSessionEvidenceEvent) => {
      console.info(JSON.stringify(event));
    });

  const deploymentSha =
    (env.VERCEL_GIT_COMMIT_SHA ?? env.NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA ?? "")
      .trim() || null;

  const event: VerifiedSessionEvidenceEvent = {
    event: VERIFIED_SESSION_EVIDENCE_EVENT,
    ts: now().toISOString(),
    source: input.source,
    outcome: input.outcome,
    uidMatch: input.uidMatch ?? null,
    verifiedClaim: input.verifiedClaim ?? null,
    reasonCode: input.reasonCode ?? null,
    correlationId: normalizeVerifiedSessionCorrelationId(input.correlationId),
    deploymentSha,
  };

  try {
    log(event);
  } catch {
    /* observability must never break auth */
  }

  return event;
}
