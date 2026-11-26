"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

import { useFirebaseAuth } from "@/components/auth/FirebaseAuthProvider";
import { mobileReadable } from "@/lib/auth/mobileReadableStyles";
import { FOREST_LEAVE_LABEL } from "@/lib/auth/forestSessionCopy";
import { resolveEmailVerificationPendingUi } from "@/lib/auth/emailVerificationPendingUi";
import {
  ensureVerifiedSessionBeforeProductNavigation,
  VERIFIED_SESSION_SYNC_FAILED_MESSAGE,
} from "@/lib/auth/ensureVerifiedSessionBeforeProductNav";
import { LOG_HOUSE_GO_LABEL } from "@/lib/journal/logHouseLabels";
import {
  FIRST_VISIT_RESIDENT_REGISTRATION_COMPLETE_BODY,
  FIRST_VISIT_RESIDENT_REGISTRATION_COMPLETE_BUTTON,
  FIRST_VISIT_RESIDENT_REGISTRATION_COMPLETE_TITLE,
} from "@/lib/onboarding/firstVisitWizard/residentRegistrationCopy";

/** マイページ下部：控えめなログアウト導線 */
export function MyPageLogoutButton({ className = "" }: { className?: string }) {
  const router = useRouter();
  const { signOutUser } = useFirebaseAuth();

  return (
    <div className={`border-t border-stone-200 pt-4 ${className}`.trim()}>
      <button
        type="button"
        className={`${mobileReadable.buttonSecondary} w-full sm:w-auto`}
        onClick={() => {
          void (async () => {
            await signOutUser();
            router.push("/");
            router.refresh();
          })();
        }}
      >
        {FOREST_LEAVE_LABEL}
      </button>
    </div>
  );
}

/** ログイン済みで /login に来たときの案内 */
export function AlreadyLoggedInPanel() {
  const router = useRouter();
  const { signOutUser, user } = useFirebaseAuth();
  const [enterError, setEnterError] = useState<string | null>(null);
  const [enterBusy, setEnterBusy] = useState(false);

  return (
    <div className="mx-auto max-w-md space-y-5 rounded-xl border border-stone-200 bg-white p-6 shadow-sm sm:p-8">
      <div className="space-y-2 text-center">
        <h1 className={mobileReadable.pageTitle}>すでに森のなかにいます</h1>
        <p className={mobileReadable.body}>{LOG_HOUSE_GO_LABEL}か、森から出られます。</p>
      </div>

      <div className="space-y-3">
        <button
          type="button"
          className={mobileReadable.buttonPrimary}
          disabled={enterBusy}
          onClick={() => {
            void (async () => {
              if (enterBusy) return;
              setEnterBusy(true);
              setEnterError(null);
              const gate = await ensureVerifiedSessionBeforeProductNavigation(user);
              if (!gate.ok) {
                setEnterError(VERIFIED_SESSION_SYNC_FAILED_MESSAGE);
                setEnterBusy(false);
                return;
              }
              router.push("/orders");
              router.refresh();
            })();
          }}
        >
          {LOG_HOUSE_GO_LABEL}
        </button>
        {enterError ? (
          <p className={mobileReadable.helper} role="alert">
            {enterError}
          </p>
        ) : null}
        <button
          type="button"
          className={mobileReadable.buttonSecondary}
          onClick={() => {
            void (async () => {
              await signOutUser();
              router.refresh();
            })();
          }}
        >
          {FOREST_LEAVE_LABEL}
        </button>
      </div>
    </div>
  );
}

type RegistrationCompletePanelProps = {
  welcomeEmailSent: boolean;
  variant?: "default" | "firstVisitResident";
  onGoMyPage: () => void;
};

/** 新規アカウント作成直後の案内 */
export function RegistrationCompletePanel({
  welcomeEmailSent,
  variant = "default",
  onGoMyPage,
}: RegistrationCompletePanelProps) {
  const isFirstVisit = variant === "firstVisitResident";

  return (
    <div className="mx-auto max-w-md space-y-5 rounded-xl border border-emerald-200/80 bg-white p-6 shadow-sm sm:p-8">
      <div className="space-y-3">
        <h1 className={mobileReadable.pageTitle}>
          {isFirstVisit ? FIRST_VISIT_RESIDENT_REGISTRATION_COMPLETE_TITLE : "アカウントを作成しました"}
        </h1>
        <p className={mobileReadable.body}>
          {isFirstVisit
            ? FIRST_VISIT_RESIDENT_REGISTRATION_COMPLETE_BODY
            : `このまま${LOG_HOUSE_GO_LABEL}。`}
        </p>
        {isFirstVisit ? (
          <p className={mobileReadable.helper}>
            メールアドレスとパスワードでアカウントを作成しました。
          </p>
        ) : null}
        {welcomeEmailSent ? (
          <p className={mobileReadable.helper}>
            ご登録のメールアドレスに案内メールをお送りしました。届かない場合は、迷惑メールフォルダもご確認ください。
          </p>
        ) : null}
      </div>

      <button type="button" className={mobileReadable.buttonPrimary} onClick={onGoMyPage}>
        {isFirstVisit ? FIRST_VISIT_RESIDENT_REGISTRATION_COMPLETE_BUTTON : LOG_HOUSE_GO_LABEL}
      </button>
    </div>
  );
}

type EmailVerificationPendingPanelProps = {
  phase: "sending" | "sent" | "checking" | "error" | "restored";
  errorMessage?: string | null;
  resendDisabled: boolean;
  onCheck: () => void;
  onResend: () => void;
  /** Escape: existing safe logout flow (Firebase + legacy session). */
  onLogout: () => void;
  logoutDisabled?: boolean;
  logoutErrorMessage?: string | null;
};

/** メール/パスワード：Firebase emailVerified 待ち（signup / direct login） */
export function EmailVerificationPendingPanel({
  phase,
  errorMessage,
  resendDisabled,
  onCheck,
  onResend,
  onLogout,
  logoutDisabled = false,
  logoutErrorMessage = null,
}: EmailVerificationPendingPanelProps) {
  const busy = phase === "sending" || phase === "checking";
  const ui = resolveEmailVerificationPendingUi({ phase, errorMessage });
  const checkPrimary = ui.primaryAction === "check";

  return (
    <div className="mx-auto max-w-md space-y-5 rounded-xl border border-amber-200/80 bg-white p-6 shadow-sm sm:p-8">
      <div className="space-y-3">
        <h1 className={mobileReadable.pageTitle}>{ui.heading}</h1>
        {ui.steps ? (
          <ol className={`${mobileReadable.body} list-decimal space-y-1 pl-5`}>
            {ui.steps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
        ) : null}
        {ui.welcomeDistinction ? (
          <p className={mobileReadable.helper}>{ui.welcomeDistinction}</p>
        ) : null}
        {ui.spamHint ? <p className={mobileReadable.helper}>{ui.spamHint}</p> : null}
        {ui.statusLine ? <p className={mobileReadable.helper}>{ui.statusLine}</p> : null}
        {ui.alertMessage ? (
          <p className={`${mobileReadable.helper} text-red-700`} role="alert">
            {ui.alertMessage}
          </p>
        ) : null}
        {logoutErrorMessage ? (
          <p className={`${mobileReadable.helper} text-red-700`} role="alert">
            {logoutErrorMessage}
          </p>
        ) : null}
      </div>

      <div className="space-y-3">
        {checkPrimary ? (
          <>
            <button
              type="button"
              className={mobileReadable.buttonPrimary}
              disabled={busy}
              onClick={onCheck}
            >
              確認済みかチェック
            </button>
            <button
              type="button"
              className={mobileReadable.buttonSecondary}
              disabled={busy || resendDisabled}
              onClick={onResend}
            >
              確認メールを再送
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              className={mobileReadable.buttonPrimary}
              disabled={busy || resendDisabled}
              onClick={onResend}
            >
              確認メールを再送
            </button>
            <button
              type="button"
              className={mobileReadable.buttonSecondary}
              disabled={busy}
              onClick={onCheck}
            >
              確認済みかチェック
            </button>
          </>
        )}
        <button
          type="button"
          className={mobileReadable.buttonSecondary}
          disabled={busy || logoutDisabled}
          onClick={onLogout}
        >
          {FOREST_LEAVE_LABEL}
        </button>
      </div>
    </div>
  );
}
