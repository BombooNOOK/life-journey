import Link from "next/link";
import { redirect } from "next/navigation";

import { LogHouseResidentCardPageContent } from "@/components/orders/LogHouseResidentCardPageContent";
import { LogHouseLoadErrorPanel } from "@/components/orders/LogHouseLoadErrorPanel";
import { MyPageSubpageHeader } from "@/components/orders/MyPageSubpageHeader";
import { getViewerEmailFromCookie } from "@/lib/auth/viewer";
import { isVerifiedAuthSessionEnabled } from "@/lib/auth/verifiedAuthSessionGate";
import { withPrismaConnectionRetry } from "@/lib/db/prismaRetry";
import { ensureForestResidentForEmail } from "@/lib/forestResident/forestResidentNumber";
import { LOG_HOUSE_RETURN_TO_LABEL } from "@/lib/journal/logHouseLabels";
import { runWithAccountSettingsWriteTraceContextAsync } from "@/lib/observability/accountSettingsWriteContext";

export const dynamic = "force-dynamic";

/**
 * 森の住民票 page.
 *
 * MISSION 01-B2 — Mode B (verified-auth ON): RSC / prefetch GET is read-only
 * (allowProvision=false). AccountSettings / FRN creation happens only via
 * explicit client POST mount path (same pattern as welcome_gift / I3.6).
 * Mode A keeps legacy GET provision for flag-OFF compatibility.
 */
export default async function LogHouseResidentCardPage() {
  const viewerEmail = await getViewerEmailFromCookie();
  if (!viewerEmail) {
    redirect("/login?returnTo=/orders/resident-card");
  }

  const modeB = isVerifiedAuthSessionEnabled();
  let residentCard: Awaited<ReturnType<typeof ensureForestResidentForEmail>> | null =
    null;
  let fetchError: string | null = null;

  try {
    residentCard = await runWithAccountSettingsWriteTraceContextAsync(
      {
        actorType: "lj_user_email",
        sourceHint: "orders.resident-card.page",
        route: "/orders/resident-card",
        reason: modeB ? "rsc_read_only" : "rsc_mode_a_provision",
      },
      () =>
        withPrismaConnectionRetry(() =>
          ensureForestResidentForEmail(viewerEmail, {
            allowProvision: !modeB,
          }),
        ),
    );
  } catch (e) {
    fetchError = e instanceof Error ? e.message : "住民票を取得できませんでした。";
  }

  if (fetchError) {
    return (
      <LogHouseLoadErrorPanel
        detail={fetchError}
      />
    );
  }

  // Mode B: missing card is OK — client POST provisions on actual mount.
  if (!residentCard && !modeB) {
    return (
      <LogHouseLoadErrorPanel
        detail="住民票を表示するには、もう一度ログインしてから開き直してください。"
      />
    );
  }

  return (
    <div className="mx-auto w-full max-w-md space-y-5 sm:space-y-6">
      <MyPageSubpageHeader
        title="森の住民票"
        description="あなたの森の住民としてのカードです。おなまえの変更は下のメニューからできます。"
      />

      <LogHouseResidentCardPageContent initialCard={residentCard} />

      <p>
        <Link href="/orders" className="text-sm text-stone-600 hover:text-stone-900" prefetch={false}>
          {LOG_HOUSE_RETURN_TO_LABEL}
        </Link>
      </p>
    </div>
  );
}
