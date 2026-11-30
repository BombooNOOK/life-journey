import { NextResponse } from "next/server";

import { isVerifiedAuthSessionEnabled } from "@/lib/auth/verifiedAuthSessionGate";
import {
  applyLjSessionCookie,
  clearLjSessionCookie,
  createVerifiedSessionCookie,
  extractBearerToken,
  getVerifiedViewerSession,
  VerifiedSessionError,
} from "@/lib/auth/verifiedSession";
import {
  createVerifiedSessionCorrelationId,
  emitVerifiedSessionEvidence,
  normalizeVerifiedSessionCorrelationId,
  VERIFIED_SESSION_CORRELATION_HEADER,
} from "@/lib/auth/verifiedSessionObservability";

/**
 * Verified Firebase session foundation (AI-8.1a).
 *
 * Parallel to legacy /api/auth/session — does not replace it.
 * Gate: LJD_VERIFIED_AUTH_SESSION_ENABLED=YES|1
 *
 * POST: Authorization: Bearer <Firebase ID token>
 *   → verifyIdToken → createSessionCookie → HttpOnly lj_session
 *   Body email/uid are ignored as identity sources.
 *
 * DELETE: clears lj_session only (does not revoke Firebase refresh tokens).
 *
 * GET: reports whether a verified session is present (no legacy cookie fallback).
 *
 * MISSION 01-B2: emits verified_session_evidence (no PII / tokens).
 */

export const runtime = "nodejs";

function correlationFromRequest(req: Request): string {
  const fromHeader = normalizeVerifiedSessionCorrelationId(
    req.headers.get(VERIFIED_SESSION_CORRELATION_HEADER),
  );
  return fromHeader ?? createVerifiedSessionCorrelationId();
}

function withCorrelation(
  res: NextResponse,
  correlationId: string,
): NextResponse {
  res.headers.set(VERIFIED_SESSION_CORRELATION_HEADER, correlationId);
  // Auth probe must never be served from HTTP cache (client GET after POST).
  res.headers.set("Cache-Control", "no-store");
  return res;
}

export async function GET(req: Request) {
  const correlationId = correlationFromRequest(req);

  if (!isVerifiedAuthSessionEnabled()) {
    emitVerifiedSessionEvidence({
      source: "server",
      outcome: "disabled",
      reasonCode: "VERIFIED_AUTH_DISABLED",
      correlationId,
    });
    return withCorrelation(
      NextResponse.json(
        { error: "Verified auth session is unavailable.", code: "VERIFIED_AUTH_DISABLED" },
        { status: 503 },
      ),
      correlationId,
    );
  }

  const session = await getVerifiedViewerSession();
  if (!session) {
    emitVerifiedSessionEvidence({
      source: "server",
      outcome: "unauthenticated",
      verifiedClaim: false,
      reasonCode: "OK",
      correlationId,
    });
    return withCorrelation(
      NextResponse.json({ code: "OK", authenticated: false, correlationId }),
      correlationId,
    );
  }

  emitVerifiedSessionEvidence({
    source: "server",
    outcome: "authenticated",
    verifiedClaim: true,
    reasonCode: "OK",
    correlationId,
  });
  return withCorrelation(
    NextResponse.json({
      code: "OK",
      authenticated: true,
      uid: session.uid,
      email: session.email,
      correlationId,
      ...(typeof session.emailVerified === "boolean"
        ? { emailVerified: session.emailVerified }
        : {}),
    }),
    correlationId,
  );
}

export async function POST(req: Request) {
  const correlationId = correlationFromRequest(req);

  if (!isVerifiedAuthSessionEnabled()) {
    emitVerifiedSessionEvidence({
      source: "server",
      outcome: "disabled",
      reasonCode: "VERIFIED_AUTH_DISABLED",
      correlationId,
    });
    return withCorrelation(
      NextResponse.json(
        { error: "Verified auth session is unavailable.", code: "VERIFIED_AUTH_DISABLED" },
        { status: 503 },
      ),
      correlationId,
    );
  }

  // Consume body if present, but never use email/uid from it for identity.
  if (req.headers.get("content-type")?.includes("application/json")) {
    try {
      await req.json();
    } catch {
      // Ignore malformed JSON body — identity is Bearer-only.
    }
  }

  const idToken = extractBearerToken(req.headers.get("authorization"));
  if (!idToken) {
    emitVerifiedSessionEvidence({
      source: "server",
      outcome: "missing_bearer",
      verifiedClaim: false,
      reasonCode: "MISSING_BEARER",
      correlationId,
    });
    return withCorrelation(
      NextResponse.json(
        { error: "Authorization Bearer token is required.", code: "MISSING_BEARER" },
        { status: 401 },
      ),
      correlationId,
    );
  }

  try {
    const { sessionCookie, claims } = await createVerifiedSessionCookie(idToken);
    const verifiedClaim = claims.emailVerified === true;
    emitVerifiedSessionEvidence({
      source: "server",
      outcome: "created",
      // Server verified the token; client must still compare response uid.
      uidMatch: null,
      verifiedClaim,
      reasonCode: "OK",
      correlationId,
    });
    const res = NextResponse.json({
      code: "OK",
      uid: claims.uid,
      email: claims.email,
      correlationId,
      ...(typeof claims.emailVerified === "boolean"
        ? { emailVerified: claims.emailVerified }
        : {}),
    });
    applyLjSessionCookie(res, sessionCookie);
    return withCorrelation(res, correlationId);
  } catch (error) {
    const reasonCode =
      error instanceof VerifiedSessionError
        ? error.code
        : "SESSION_CREATE_FAILED";
    const status =
      error instanceof VerifiedSessionError ? error.status : 401;
    emitVerifiedSessionEvidence({
      source: "server",
      outcome: "failed",
      verifiedClaim: false,
      reasonCode,
      correlationId,
    });
    return withCorrelation(
      NextResponse.json(
        { error: "Verified session creation failed.", code: reasonCode },
        { status },
      ),
      correlationId,
    );
  }
}

export async function DELETE(req: Request) {
  const correlationId = correlationFromRequest(req);

  if (!isVerifiedAuthSessionEnabled()) {
    emitVerifiedSessionEvidence({
      source: "server",
      outcome: "disabled",
      reasonCode: "VERIFIED_AUTH_DISABLED",
      correlationId,
    });
    return withCorrelation(
      NextResponse.json(
        { error: "Verified auth session is unavailable.", code: "VERIFIED_AUTH_DISABLED" },
        { status: 503 },
      ),
      correlationId,
    );
  }

  emitVerifiedSessionEvidence({
    source: "server",
    outcome: "cleared",
    reasonCode: "OK",
    correlationId,
  });
  const res = NextResponse.json({ code: "OK", correlationId });
  clearLjSessionCookie(res);
  return withCorrelation(res, correlationId);
}
