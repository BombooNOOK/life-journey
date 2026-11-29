import { NextResponse } from "next/server";

import { isVerifiedAuthSessionEnabled } from "@/lib/auth/verifiedAuthSessionGate";
import { getVerifiedViewerSession } from "@/lib/auth/verifiedSession";
import {
  emitVerifiedSessionEvidence,
  normalizeVerifiedSessionCorrelationId,
  type VerifiedSessionEvidenceOutcome,
} from "@/lib/auth/verifiedSessionObservability";

/**
 * Client-reported verified-session evidence (MISSION 01-B2 / 01-B3).
 *
 * Accepts only safe booleans / opaque correlation ids.
 * Never accepts uid / email / token / cookie values.
 *
 * IMPORTANT — this endpoint is diagnostic only:
 * - Does NOT create/clear sessions
 * - Does NOT grant ownership / auth authority
 * - Client `uidMatch` alone is NEVER treated as server auth success
 * - correlationId is opaque correlation, not a credential
 *
 * When outcome=verified, a live lj_session must already exist (server-side check).
 * Spoofed "verified" without a session is logged as failed / CLIENT_OUTCOME_NO_SESSION.
 */

export const runtime = "nodejs";

const ALLOWED_OUTCOMES = new Set<VerifiedSessionEvidenceOutcome>([
  "verified",
  "failed",
  "uid_mismatch",
  "cleared",
]);

const ALLOWED_BODY_KEYS = new Set([
  "correlationId",
  "outcome",
  "uidMatch",
]);

function mapOutcome(raw: string): VerifiedSessionEvidenceOutcome | null {
  if (ALLOWED_OUTCOMES.has(raw as VerifiedSessionEvidenceOutcome)) {
    return raw as VerifiedSessionEvidenceOutcome;
  }
  return null;
}

export async function POST(req: Request) {
  if (!isVerifiedAuthSessionEnabled()) {
    return NextResponse.json(
      { error: "Verified auth session is unavailable.", code: "VERIFIED_AUTH_DISABLED" },
      { status: 503 },
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON", code: "BAD_REQUEST" }, { status: 400 });
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ error: "Invalid body", code: "BAD_REQUEST" }, { status: 400 });
  }

  const record = body as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (!ALLOWED_BODY_KEYS.has(key)) {
      // Ignore unknown keys for forward-compat, but never read them as identity.
      continue;
    }
  }

  const correlationId = normalizeVerifiedSessionCorrelationId(
    typeof record.correlationId === "string" ? record.correlationId : null,
  );
  const outcome = typeof record.outcome === "string" ? mapOutcome(record.outcome) : null;
  const uidMatch =
    typeof record.uidMatch === "boolean" ? record.uidMatch : null;

  if (!correlationId || !outcome) {
    return NextResponse.json(
      { error: "correlationId and outcome required", code: "BAD_REQUEST" },
      { status: 400 },
    );
  }

  // Consistency: verified requires uidMatch===true; uid_mismatch requires false.
  if (outcome === "verified" && uidMatch !== true) {
    return NextResponse.json(
      { error: "verified requires uidMatch=true", code: "BAD_REQUEST" },
      { status: 400 },
    );
  }
  if (outcome === "uid_mismatch" && uidMatch !== false) {
    return NextResponse.json(
      { error: "uid_mismatch requires uidMatch=false", code: "BAD_REQUEST" },
      { status: 400 },
    );
  }

  // Server-side gate: "verified" client report is only accepted when a session
  // cookie is actually present. This does not prove uid equality (that's client
  // compare + server create evidence), but blocks trivial spoofed success logs.
  if (outcome === "verified") {
    const session = await getVerifiedViewerSession();
    if (!session) {
      emitVerifiedSessionEvidence({
        source: "client",
        outcome: "failed",
        uidMatch,
        verifiedClaim: false,
        reasonCode: "CLIENT_OUTCOME_NO_SESSION",
        correlationId,
      });
      return NextResponse.json(
        { error: "No verified session", code: "NO_SESSION", correlationId },
        { status: 409 },
      );
    }
  }

  emitVerifiedSessionEvidence({
    source: "client",
    outcome,
    uidMatch,
    verifiedClaim: null,
    reasonCode: "CLIENT_REPORTED",
    correlationId,
  });

  return NextResponse.json({ code: "OK", correlationId });
}
