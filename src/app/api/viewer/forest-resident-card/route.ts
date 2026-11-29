import { NextResponse } from "next/server";

import {
  deliverWelcomeAcornGiftForEmail,
  ensureForestResidentForEmail,
  updateForestResidentDisplayName,
} from "@/lib/forestResident/forestResidentNumber";
import { getViewerEmailFromCookie } from "@/lib/auth/viewer";
import { isVerifiedAuthSessionEnabled } from "@/lib/auth/verifiedAuthSessionGate";
import { listProfilesAndActiveProfileId } from "@/lib/profile/activeProfile";
import { runWithAccountSettingsWriteTraceContextAsync } from "@/lib/observability/accountSettingsWriteContext";

/**
 * Forest resident card.
 *
 * AI-X6.7C1.5A2-I3.6:
 * - GET: read/provision card metadata only — does NOT award welcome_gift.
 * - POST: provision + explicit welcome gift mutation (idempotent).
 *
 * MISSION 01-B2:
 * - Mode B GET: allowProvision=false (no AccountSettings/FRN create).
 * - Mode B POST: allowProvision=true (UNBOUND email bootstrap still allowed
 *   per I3.9 identity_not_bound contract; not auto identity-binding).
 * - Mode A: GET may still provision (flag-OFF compatibility).
 */

const ROUTE = "/api/viewer/forest-resident-card";

async function loadResidentCardForViewer(
  email: string,
  allowProvision: boolean,
) {
  // Profile bootstrap is a write — only on explicit provision (POST).
  if (allowProvision) {
    await listProfilesAndActiveProfileId(email);
  }
  return ensureForestResidentForEmail(email, { allowProvision });
}

export async function GET() {
  const email = await getViewerEmailFromCookie();
  if (!email) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const modeB = isVerifiedAuthSessionEnabled();
  const allowProvision = !modeB;

  try {
    const card = await runWithAccountSettingsWriteTraceContextAsync(
      {
        actorType: "lj_user_email",
        sourceHint: "api.viewer.forest-resident-card.GET",
        route: ROUTE,
        reason: allowProvision ? "get_mode_a_provision" : "get_read_only",
      },
      () => loadResidentCardForViewer(email, allowProvision),
    );
    if (!card) {
      return NextResponse.json(
        {
          error: modeB
            ? "Resident card not provisioned"
            : "Verified session required",
          code: modeB ? "not_provisioned" : "verified_session_required",
        },
        { status: modeB ? 404 : 503 },
      );
    }
    return NextResponse.json({ card });
  } catch (e) {
    console.error("[GET /api/viewer/forest-resident-card]", e);
    return NextResponse.json({ error: "Failed to load resident card" }, { status: 500 });
  }
}

export async function POST() {
  const email = await getViewerEmailFromCookie();
  if (!email) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const card = await runWithAccountSettingsWriteTraceContextAsync(
      {
        actorType: "lj_user_email",
        sourceHint: "api.viewer.forest-resident-card.POST",
        route: ROUTE,
        reason: "explicit_provision",
      },
      () => loadResidentCardForViewer(email, true),
    );
    if (!card) {
      return NextResponse.json(
        { error: "Verified session required", code: "verified_session_required" },
        { status: 503 },
      );
    }
    // Explicit mutation path only — never from GET/render.
    await deliverWelcomeAcornGiftForEmail(email);
    return NextResponse.json({ card });
  } catch (e) {
    console.error("[POST /api/viewer/forest-resident-card]", e);
    return NextResponse.json({ error: "Failed to provision resident card" }, { status: 500 });
  }
}

export async function PATCH(req: Request) {
  const email = await getViewerEmailFromCookie();
  if (!email) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const json = (await req.json()) as { displayName?: unknown };
    const result = await runWithAccountSettingsWriteTraceContextAsync(
      {
        actorType: "lj_user_email",
        sourceHint: "api.viewer.forest-resident-card.PATCH",
        route: ROUTE,
        reason: "display_name_update",
      },
      () => updateForestResidentDisplayName(email, json.displayName),
    );
    if ("error" in result) {
      return NextResponse.json({ error: result.error }, { status: 400 });
    }
    return NextResponse.json({ card: result });
  } catch (e) {
    console.error("[PATCH /api/viewer/forest-resident-card]", e);
    return NextResponse.json({ error: "Failed to update display name" }, { status: 500 });
  }
}
