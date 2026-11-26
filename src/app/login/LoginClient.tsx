"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  GoogleAuthProvider,
  type UserCredential,
  createUserWithEmailAndPassword,
  getAdditionalUserInfo,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
} from "firebase/auth";

import { useFirebaseAuth } from "@/components/auth/FirebaseAuthProvider";
import {
  AlreadyLoggedInPanel,
  EmailVerificationPendingPanel,
  RegistrationCompletePanel,
} from "@/components/auth/AuthSessionPanels";
import { InlineHelpButton } from "@/components/ui/InlineHelpButton";
import { OwlLoadingInline } from "@/components/ui/OwlLoadingInline";
import { OwlLoadingPanel } from "@/components/ui/OwlLoadingPanel";
import { OwlSpinIndicator } from "@/components/ui/OwlSpinIndicator";
import {
  firstVisitResidentRegistrationExistingLinkClass,
  firstVisitResidentRegistrationInputClass,
  firstVisitResidentRegistrationLabelClass,
  firstVisitResidentRegistrationSubmitClass,
  firstVisitResidentRegistrationSupplementClass,
  firstVisitResidentRegistrationTitleClass,
} from "@/components/guide/first-visit/firstVisitResidentRegistrationStyles";
import {
  createEmailVerificationController,
  EMAIL_VERIFICATION_PENDING_SESSION_KEY,
  EMAIL_VERIFICATION_RESEND_COOLDOWN_MS,
  shouldSkipVerifiedAuthCompletion,
} from "@/lib/auth/emailVerificationFlow";
import {
  ensureVerifiedSessionBeforeProductNavigation,
  VERIFIED_SESSION_SYNC_FAILED_MESSAGE,
} from "@/lib/auth/ensureVerifiedSessionBeforeProductNav";
import {
  resolvePasswordSignInAdmission,
  shouldRestoreEmailVerificationPendingUi,
  shouldShowAlreadyLoggedInPanel,
} from "@/lib/onboarding/firstVisitWizard/emailVerificationAdmission";
import { emailVerificationPendingPhaseOnFirebaseRestore } from "@/lib/auth/emailVerificationPendingUi";
import { runVerificationPendingLogout } from "@/lib/auth/verificationPendingLogout";
import { mobileReadable } from "@/lib/auth/mobileReadableStyles";
import { getPasswordResetSentNotice } from "@/lib/auth/passwordResetCopy";
import { sendLjEmailVerification } from "@/lib/auth/sendEmailVerificationSafe";
import { sendLjPasswordResetEmail } from "@/lib/auth/sendPasswordResetEmailSafe";
import {
  clearGoogleOAuthRedirectFlow,
  isGoogleOAuthFlowCookieActive,
  markGoogleOAuthRedirectFlow,
  readOAuthReturnPendingAgeMs,
  stashOAuthReturnTo,
  syncLjAuthClientCookies,
  isLjLoggedInOnClient,
} from "@/lib/auth/clientCookies";
import {
  detectInAppBrowserLabel,
  inAppBrowserGoogleLoginWarning,
} from "@/lib/auth/inAppBrowser";
import { getFirebaseAuth, waitForFirebaseAuthPersistence } from "@/lib/firebase/client";
import {
  LOG_HOUSE_GO_LABEL,
  LOG_HOUSE_MOVING_LABEL,
  LOG_HOUSE_SHORT_LABEL,
} from "@/lib/journal/logHouseLabels";

import { buildLoginHref, firstVisitPostRegisterDestination, isFirstVisitLoghouseReturnTo, resolveLoginFlow, resolveSafeReturnTo } from "./loginFlow";
import type { LoginFlowIntent } from "./loginFlow";
import {
  FIRST_VISIT_RESIDENT_REGISTRATION_EXISTING_LOGIN_LINK,
  FIRST_VISIT_RESIDENT_REGISTRATION_FORM_SUPPLEMENT,
  FIRST_VISIT_RESIDENT_REGISTRATION_LOGIN_BUTTON,
  FIRST_VISIT_RESIDENT_REGISTRATION_NOTE,
  FIRST_VISIT_RESIDENT_REGISTRATION_OWL_QUOTE,
  FIRST_VISIT_RESIDENT_REGISTRATION_SUPPLEMENT,
  FIRST_VISIT_RESIDENT_REGISTRATION_TITLE,
} from "@/lib/onboarding/firstVisitWizard/residentRegistrationCopy";
import { FIRST_VISIT_ROUTES } from "@/lib/onboarding/firstVisitWizard/routes";
import {
  FIRST_VISIT_RESIDENT_CARD_LOADING_HINT,
  FIRST_VISIT_RESIDENT_CARD_LOADING_LABEL,
} from "@/lib/onboarding/firstVisitWizard/loadingCopy";
import { readFirstVisitFromRegisterFlag, setFirstVisitWelcomeEmailSentFlag, beginFirstVisitRegisterHandoff } from "@/lib/onboarding/firstVisitWizard/session";

const OAUTH_LOGIN_FAILURE_TIMEOUT_MS = 30_000;
const FIRST_VISIT_POST_REGISTER_SETTLE_MS = 400;

const LOGIN_BROWSER_HELP = (
  <p className="mt-1.5">
    スマホで安心して使うには、Safari または Chrome で URL を直接開いてください（LINE
    等のアプリ内ブラウザは不安定なことがあります）。iPhone ではまずポップアップで Google
    が開き、うまくいかないときだけ Google へ移動する方式になります。Mac の Chrome
    でも小さなウィンドウ（ポップアップ）で Google が開きます。ポップアップをブロックしている場合は許可してください。
  </p>
);

/**
 * Mac／Windows のデスクトップ Chrome（Chromium 系）。ポップアップ後の `router.push` で
 * セッション Cookie が間に合わないときがあるため `browserWantsFullPagePostLoginNavigation` に使う。
 */
function isLikelyChromiumDesktop(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent;
  if (/Android|iPhone|iPad|iPod|webOS|Mobile/i.test(ua)) return false;
  if (!/Chrome/i.test(ua)) return false;
  if (/(Edg|OPR|Opera|Firefox|FxiOS)/i.test(ua)) return false;
  return true;
}

/**
 * Safari 系・モバイル・デスクトップ Chrome: `fetch(/api/auth/session)` 直後の `router.push` だと
 * Set-Cookie が次の RSC に乗らずミドルウェアで `/login` に戻されることがある → フルページ遷移にする。
 *
 * Chrome M115+ で Vercel 等にホストしている場合、`signInWithRedirect` はサードパーティストレージ制限で
 * getRedirectResult が常に空になる（Firebase 公式の redirect best practices）。Chrome デスクトップは
 * ポップアップ方式に戻す前提。
 */
function browserWantsFullPagePostLoginNavigation(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent;
  const isIosLike =
    /iPad|iPhone|iPod/i.test(ua) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  if (isIosLike || /Android/i.test(ua)) return true;
  if (isLikelyChromiumDesktop()) return true;
  // デスクトップ Safari（Chrome / Edge / Opera / Firefox は除外）
  if (!/Safari/i.test(ua)) return false;
  if (/(Chrome|Chromium|CriOS|Edg|OPR|Firefox|FxiOS)/i.test(ua)) return false;
  return true;
}

/** Google リダイレクトで `/login` に着地した直後（クッキー／保留フラグで検知） */
function readLoginOAuthReturnLikely(): boolean {
  if (typeof window === "undefined") return false;
  if (window.location.pathname !== "/login") return false;
  return isGoogleOAuthFlowCookieActive() || readOAuthReturnPendingAgeMs() != null;
}

function FirstVisitResidentCardLoadingPanel({ layout = "page" }: { layout?: "page" | "card" }) {
  return (
    <OwlLoadingPanel
      layout={layout}
      label={FIRST_VISIT_RESIDENT_CARD_LOADING_LABEL}
      hint={FIRST_VISIT_RESIDENT_CARD_LOADING_HINT}
    />
  );
}

function PostLoginTransitionOverlay({
  variant = "oauth-return",
}: {
  variant?: "oauth-return" | "already-signed-in";
}) {
  const isAlreadySignedIn = variant === "already-signed-in";
  return (
    <div
      className={
        isAlreadySignedIn
          ? "mx-auto max-w-md space-y-3 rounded-xl border border-stone-200 bg-white p-8 text-center shadow-sm"
          : "fixed inset-0 z-[200] flex items-center justify-center bg-stone-900/35 px-4 backdrop-blur-[2px]"
      }
      role="status"
      aria-live="polite"
      aria-busy="true"
    >
      <div
        className={
          isAlreadySignedIn
            ? undefined
            : "mx-auto max-w-md space-y-3 rounded-xl border border-stone-200 bg-white p-8 text-center shadow-lg"
        }
      >
        <OwlSpinIndicator size="md" />
        <p className="text-base font-semibold text-stone-900">{LOG_HOUSE_MOVING_LABEL}</p>
        {isAlreadySignedIn ? (
          <p className="text-sm leading-relaxed text-stone-600">ログイン済みのため、自動で次の画面へ進みます。</p>
        ) : (
          <p className="text-sm leading-relaxed text-stone-600">
            Google でのサインインから戻ってきたあと、一度この画面を経由します。ログインが取り込め次第、自動で次の画面へ進みます。フクロウが回っているあいだはそのままお待ちください。
          </p>
        )}
      </div>
    </div>
  );
}

function pickErrorMessage(e: unknown, fallback: string): string {
  const raw =
    e instanceof Error
      ? e.message
      : typeof e === "object" && e !== null && "message" in e
        ? String((e as { message: unknown }).message)
        : fallback;

  if (raw.includes("auth/email-already-in-use")) {
    return "このメールアドレスはすでに登録されています。下の「すでにアカウントをお持ちの方はログイン」から入ってください。";
  }
  if (raw.includes("auth/account-exists-with-different-credential")) {
    return "このメールアドレスは別のログイン方法で登録済みです。Googleで続けるか、別のメールアドレスを使ってください。";
  }
  if (raw.includes("auth/unauthorized-domain")) {
    return "このアクセス先はログイン許可設定に含まれていません。Firebase の承認済みドメイン設定をご確認ください。";
  }
  if (raw.includes("requested action is invalid")) {
    return "Googleログインの設定に問題があります。時間をおいて再試行してください。";
  }
  if (raw.includes("auth/popup-closed-by-user")) {
    return "Googleの選択画面を閉じたため、ログインは完了していません。もう一度お試しください。";
  }
  if (
    raw.includes("auth/popup-blocked") ||
    raw.includes("popup-blocked") ||
    raw.includes("auth/cancelled-popup-request")
  ) {
    return "ポップアップがブロックされています。Safari のアドレスバー左の「aA」→「ポップアップを許可」、または画面下の「ブロックされたポップアップ」から許可して、もう一度「Google で続ける」を押してください。";
  }
  if (
    raw.includes("auth/invalid-login-credentials") ||
    raw.includes("auth/invalid-credential") ||
    raw.includes("auth/wrong-password") ||
    raw.includes("auth/user-not-found")
  ) {
    return "メールアドレスかパスワードが違います。入力内容をもう一度確認してください。";
  }

  return raw.trim() || fallback;
}

export function LoginClient({
  returnToRaw,
  flowIntent = null,
  appearance = "default",
}: {
  returnToRaw: string | null;
  flowIntent?: LoginFlowIntent | null;
  appearance?: "default" | "firstVisitEmbedded";
}) {
  const router = useRouter();
  const { user, loading: authLoading, signOutUser } = useFirebaseAuth();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyGoogle, setBusyGoogle] = useState(false);
  const [busyEmail, setBusyEmail] = useState(false);
  const [busyReset, setBusyReset] = useState(false);
  const [showResetFeedback, setShowResetFeedback] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [registrationComplete, setRegistrationComplete] = useState<{
    welcomeEmailSent: boolean;
  } | null>(null);
  const [emailVerificationPending, setEmailVerificationPending] = useState<{
    welcomeEmailSent: boolean;
    isFirstVisit: boolean;
    phase: "sending" | "sent" | "checking" | "error" | "restored";
    errorMessage: string | null;
  } | null>(null);
  const [pendingLogoutBusy, setPendingLogoutBusy] = useState(false);
  const [pendingLogoutError, setPendingLogoutError] = useState<string | null>(null);
  /** Phase to resume after check when still pending — must not invent "sent". */
  const verificationPhaseBeforeCheckRef = useRef<
    "sending" | "sent" | "checking" | "error" | "restored" | null
  >(null);
  const [resendAvailableAtMs, setResendAvailableAtMs] = useState(0);
  const [resendTick, setResendTick] = useState(0);
  /** iOS/Android の Google ポップアップ成功後にフルページ遷移する直前だけ表示 */
  const [fullPagePostLoginPending, setFullPagePostLoginPending] = useState(false);
  /** Google リダイレクトで `/login` に戻った最初から全画面案内（`dynamic` の ssr:false とセット） */
  const [oauthReturnHandoffUi, setOauthReturnHandoffUi] = useState(() => readLoginOAuthReturnLikely());
  /** Google から戻った直後に再描画してバナーを出す（Safari は pageshow が必要なことがある） */
  const [oauthReturnSurface, setOauthReturnSurface] = useState(0);
  const inAppBrowserLabel =
    typeof navigator === "undefined" ? null : detectInAppBrowserLabel();
  const inAppBrowserWarning = inAppBrowserGoogleLoginWarning(inAppBrowserLabel);
  /** 連打で途中状態が重なり「3回押すと入る」になるのを防ぐ */
  const googleSignInLock = useRef(false);
  const oauthReturnNavLock = useRef(false);
  const registerNavLock = useRef(false);
  const emailVerificationControllerRef = useRef(
    createEmailVerificationController({
      sendVerification: (u) => sendLjEmailVerification(u as import("firebase/auth").User),
    }),
  );
  const emailInputRef = useRef<HTMLInputElement>(null);
  const feedbackRef = useRef<HTMLDivElement>(null);
  const resetSectionRef = useRef<HTMLDivElement>(null);

  const returnTo = resolveSafeReturnTo(returnToRaw);
  const loginFlow = resolveLoginFlow(returnTo, flowIntent);
  const isRegisterFlow = loginFlow === "register";
  const isFirstVisitRegisterFlow =
    isRegisterFlow && isFirstVisitLoghouseReturnTo(returnTo);
  const isFirstVisitEmbedded = appearance === "firstVisitEmbedded" && isFirstVisitRegisterFlow;
  const postRegisterDestination = isFirstVisitLoghouseReturnTo(returnTo)
    ? firstVisitPostRegisterDestination()
    : "/orders";
  const cookieLoggedIn = isLjLoggedInOnClient();
  const awaitingFirstVisitVerification =
    (isFirstVisitRegisterFlow || isFirstVisitEmbedded) &&
    shouldSkipVerifiedAuthCompletion(user);
  /** Any surface: unverified password must not see AlreadyLoggedIn → /orders. */
  const isAlreadySignedIn = shouldShowAlreadyLoggedInPanel({
    authLoading,
    user,
    hasSignedInSignal: Boolean(user) || cookieLoggedIn,
    oauthReturnHandoffUi,
  });

  const showGoogleReturnBanner =
    !authLoading &&
    !user &&
    (isGoogleOAuthFlowCookieActive() || readOAuthReturnPendingAgeMs() != null);

  useLayoutEffect(() => {
    const bump = () => {
      setOauthReturnSurface((n) => n + 1);
      if (readLoginOAuthReturnLikely()) {
        setOauthReturnHandoffUi(true);
      }
    };
    bump();
    window.addEventListener("pageshow", bump);
    return () => window.removeEventListener("pageshow", bump);
  }, []);

  useEffect(() => {
    if (authLoading) return;
    if (user) {
      setOauthReturnHandoffUi(false);
      return;
    }
    if (isGoogleOAuthFlowCookieActive() || readOAuthReturnPendingAgeMs() != null) return;
    setOauthReturnHandoffUi(false);
  }, [authLoading, user]);

  const navigateAfterLogin = useCallback(
    (target: string) => {
      router.push(target);
      router.refresh();
    },
    [router],
  );

  const navigateAfterFirstVisitRegister = useCallback(
    async (welcomeEmailSent: boolean) => {
      registerNavLock.current = true;
      setFirstVisitWelcomeEmailSentFlag(welcomeEmailSent);
      beginFirstVisitRegisterHandoff();
      const dest = firstVisitPostRegisterDestination();
      if (browserWantsFullPagePostLoginNavigation()) {
        await new Promise((resolve) => setTimeout(resolve, FIRST_VISIT_POST_REGISTER_SETTLE_MS));
        window.location.replace(new URL(dest, window.location.origin).toString());
        return;
      }
      router.replace(dest);
      router.refresh();
    },
    [router],
  );

  /** 登録直後に `/login` へ一瞬着地したとき、フォームを出さず住民票へ戻す */
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (window.location.pathname !== "/login") return;
    if (!readFirstVisitFromRegisterFlag()) return;
    // Unverified password must stay on verification pending — never resident-card.
    if (shouldSkipVerifiedAuthCompletion(user ?? auth()?.currentUser ?? null)) {
      registerNavLock.current = false;
      return;
    }

    registerNavLock.current = true;
    const dest = firstVisitPostRegisterDestination();
    let cancelled = false;

    void (async () => {
      try {
        const auth = getFirebaseAuth({ deferPersistence: true });
        await waitForFirebaseAuthPersistence(auth);
        if (typeof auth.authStateReady === "function") {
          await auth.authStateReady();
        }
        if (shouldSkipVerifiedAuthCompletion(auth.currentUser)) {
          registerNavLock.current = false;
          return;
        }
        const deadline = Date.now() + 15_000;
        while (Date.now() < deadline && !cancelled) {
          if (shouldSkipVerifiedAuthCompletion(auth.currentUser)) {
            registerNavLock.current = false;
            return;
          }
          const signedEmail = user?.email?.trim() || auth.currentUser?.email?.trim();
          if (signedEmail || isLjLoggedInOnClient()) {
            const sessionGate = await ensureVerifiedSessionBeforeProductNavigation(
              auth.currentUser ?? user,
            );
            if (!sessionGate.ok) {
              registerNavLock.current = false;
              return;
            }
            await new Promise((resolve) => setTimeout(resolve, FIRST_VISIT_POST_REGISTER_SETTLE_MS));
            if (!cancelled) {
              window.location.replace(new URL(dest, window.location.origin).toString());
            }
            return;
          }
          await new Promise((resolve) => setTimeout(resolve, 120));
          if (typeof auth.authStateReady === "function") {
            await auth.authStateReady();
          }
        }
      } catch {
        /* noop */
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [user]);

  const finalizeGoogleLoginAndGo = useCallback(
    async (input: { email: string | null; isNewGoogleUser?: boolean; showTransition?: boolean }) => {
      if (oauthReturnNavLock.current) return;
      oauthReturnNavLock.current = true;
      const hardNav = browserWantsFullPagePostLoginNavigation();
      if (input.showTransition && hardNav && !isFirstVisitLoghouseReturnTo(returnTo)) {
        flushSync(() => setFullPagePostLoginPending(true));
      }
      clearGoogleOAuthRedirectFlow();
      setOauthReturnHandoffUi(false);
      syncLjAuthClientCookies({ email: input.email });
      await fetch("/api/auth/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: input.email ?? "" }),
        credentials: "same-origin",
      }).catch(() => {});
      const firebaseUser = auth()?.currentUser ?? user;
      const sessionGate = await ensureVerifiedSessionBeforeProductNavigation(firebaseUser);
      if (!sessionGate.ok) {
        oauthReturnNavLock.current = false;
        setFullPagePostLoginPending(false);
        setError(VERIFIED_SESSION_SYNC_FAILED_MESSAGE);
        return;
      }
      if (input.isNewGoogleUser && isFirstVisitLoghouseReturnTo(returnTo)) {
        beginFirstVisitRegisterHandoff();
        setFirstVisitWelcomeEmailSentFlag(false);
      }
      const destination =
        input.isNewGoogleUser && isFirstVisitLoghouseReturnTo(returnTo)
          ? firstVisitPostRegisterDestination()
          : returnTo;
      if (hardNav) {
        await new Promise((r) => setTimeout(r, 400));
        window.location.replace(new URL(destination, window.location.origin).toString());
        return;
      }
      if (isFirstVisitLoghouseReturnTo(returnTo) && destination === firstVisitPostRegisterDestination()) {
        router.replace(destination);
        router.refresh();
        return;
      }
      navigateAfterLogin(destination);
    },
    [navigateAfterLogin, returnTo, user],
  );

  /** Google リダイレクト戻り：React の user 反映が遅れても currentUser が立っていれば進める */
  const tryFinishPendingOAuthReturn = useCallback(async () => {
    const oauthPending =
      oauthReturnHandoffUi ||
      isGoogleOAuthFlowCookieActive() ||
      readOAuthReturnPendingAgeMs() != null;
    if (!oauthPending || authLoading || oauthReturnNavLock.current) return;

    let auth: ReturnType<typeof getFirebaseAuth>;
    try {
      auth = getFirebaseAuth({ deferPersistence: true });
    } catch {
      return;
    }
    await waitForFirebaseAuthPersistence(auth);
    if (typeof auth.authStateReady === "function") {
      await auth.authStateReady();
    }
    const signed = user ?? auth.currentUser;
    if (!signed?.email?.trim()) return;

    await finalizeGoogleLoginAndGo({
      email: signed.email,
      showTransition: true,
    });
  }, [authLoading, finalizeGoogleLoginAndGo, oauthReturnHandoffUi, user]);

  useEffect(() => {
    void tryFinishPendingOAuthReturn();
  }, [tryFinishPendingOAuthReturn, oauthReturnSurface]);

  useEffect(() => {
    if (authLoading) return;
    if (user) {
      clearGoogleOAuthRedirectFlow();
      return;
    }
    const pendingAge = readOAuthReturnPendingAgeMs();
    if (pendingAge == null && !isGoogleOAuthFlowCookieActive()) return;

    const id = window.setTimeout(() => {
      void (async () => {
        try {
          await tryFinishPendingOAuthReturn();
          if (oauthReturnNavLock.current) return;

          const auth = getFirebaseAuth();
          if (auth.currentUser?.email?.trim()) return;
          if (readOAuthReturnPendingAgeMs() == null && !isGoogleOAuthFlowCookieActive()) return;
          clearGoogleOAuthRedirectFlow();
          setOauthReturnHandoffUi(false);
          setError(
            [
              "Googleから戻りましたが、この端末でログイン状態を取り込めませんでした（Firebase がエラーを出さないことがあります）。",
              "",
              "試すこと：",
              "1）LINE・Instagram などの「アプリ内ブラウザ」ではなく、Safari または Chrome で URL を直接開き直す",
              "2）プライベート／シークレットをやめ、通常タブで開く",
              "3）ホーム画面に追加したショートカットから開いている場合は、一度 Safari で同じ URL を開き直す",
              "4）設定 → Safari → 詳細 → 「サイト越えトラッキング防止」をオフ（効果がない場合もあります）",
              "5）メールとパスワードでログイン（登録済みの場合）",
              "6）Mac の Chrome では、シークレットウィンドウをやめて通常ウィンドウで試す",
            ].join("\n"),
          );
        } catch {
          /* noop */
        }
      })();
    }, OAUTH_LOGIN_FAILURE_TIMEOUT_MS);
    return () => window.clearTimeout(id);
  }, [authLoading, user, oauthReturnSurface, tryFinishPendingOAuthReturn]);

  const auth = () => {
    try {
      return getFirebaseAuth();
    } catch (e) {
      setError(pickErrorMessage(e, "初期化に失敗しました。"));
      return null;
    }
  };

  const handleGoogle = async () => {
    if (googleSignInLock.current) return;
    if (inAppBrowserWarning) {
      setError(inAppBrowserWarning);
      return;
    }
    googleSignInLock.current = true;
    setBusyGoogle(true);
    try {
      setError(null);
      setNotice(null);
      let a: ReturnType<typeof getFirebaseAuth>;
      try {
        a = getFirebaseAuth({ deferPersistence: true });
      } catch (e) {
        setError(pickErrorMessage(e, "初期化に失敗しました。"));
        return;
      }
      const isIOS =
        /iPad|iPhone|iPod/i.test(navigator.userAgent) ||
        (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
      const isAndroid = /Android/i.test(navigator.userAgent);
      await waitForFirebaseAuthPersistence(a);
      if (typeof a.authStateReady === "function") {
        await a.authStateReady();
      }
      const completeGoogleSignIn = async (cred: UserCredential) => {
        await finalizeGoogleLoginAndGo({
          email: cred.user.email ?? null,
          isNewGoogleUser: getAdditionalUserInfo(cred)?.isNewUser === true,
          showTransition: true,
        });
      };
      try {
      const provider = new GoogleAuthProvider();
      /** 複数 Google アカウントがあるときに選べるようにする（デスクトップのポップアップ） */
      if (!isIOS && !isAndroid) {
        provider.setCustomParameters({ prompt: "select_account" });
      }

      /**
       * iOS / Android はまずポップアップ（リダイレクトだけだと Safari や WebView で状態が取り込めないことがある）。
       * ポップアップ失敗後にリダイレクトに落ちる。
       */
      if (isIOS || isAndroid) {
        const popupProvider = new GoogleAuthProvider();
        popupProvider.setCustomParameters({ prompt: "select_account" });
        try {
          const cred = await signInWithPopup(a, popupProvider);
          await completeGoogleSignIn(cred);
          return;
        } catch (e) {
          const raw = e instanceof Error ? e.message : String(e);
          const useRedirect =
            raw.trim().length === 0 ||
            /popup|blocked|cancelled-popup|Popup|COOP|web-storage|storage/i.test(raw) ||
            raw.includes("auth/cancelled-popup-request") ||
            raw.includes("auth/popup-blocked");
          if (useRedirect) {
            stashOAuthReturnTo(returnTo);
            markGoogleOAuthRedirectFlow();
            const redirectProvider = new GoogleAuthProvider();
            redirectProvider.setCustomParameters({ prompt: "select_account" });
            await signInWithRedirect(a, redirectProvider);
            return;
          }
          throw e;
        }
      }

      const cred = await signInWithPopup(a, provider);
      await completeGoogleSignIn(cred);
      } catch (e) {
        console.error("[login:google]", e);
        clearGoogleOAuthRedirectFlow();
        setError(pickErrorMessage(e, "Google ログインに失敗しました。"));
      }
    } finally {
      setBusyGoogle(false);
      googleSignInLock.current = false;
    }
  };

  const handleEmailSubmit = async (
    formData: FormData,
    mode: "login" | "register",
  ) => {
    setError(null);
    setNotice(null);
    setShowResetFeedback(false);
    const email = String(formData.get("email") ?? "").trim();
    const password = String(formData.get("password") ?? "");

    if (!email || !password) {
      setError("メールアドレスとパスワードの両方を入力してください。");
      return;
    }

    if (mode === "register" && password.length < 6) {
      setError("新規登録のときは、パスワードを6文字以上にしてください。");
      return;
    }

    const a = auth();
    if (!a) return;
    setBusyEmail(true);
    try {
      let cred;
      if (mode === "register") {
        cred = await createUserWithEmailAndPassword(a, email, password);
        const isFirstVisitRegister = isFirstVisitRegisterFlow || isFirstVisitEmbedded;
        // Legacy email session remains (existing product bootstrap). Verified auth /
        // Identity Binding stay blocked until Firebase emailVerified=true.
        syncLjAuthClientCookies({ email: cred.user.email ?? null });
        await fetch("/api/auth/session", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email: cred.user.email ?? "" }),
          credentials: "same-origin",
        }).catch(() => {});
        let welcomeEmailSent = false;
        if (isFirstVisitRegister) {
          void fetch("/api/auth/welcome-email", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ email: cred.user.email ?? email }),
            credentials: "same-origin",
          })
            .then(async (welcomeRes) => {
              if (!welcomeRes.ok) return;
              const welcomeData = (await welcomeRes.json()) as { sent?: boolean };
              if (welcomeData.sent === true) {
                setFirstVisitWelcomeEmailSentFlag(true);
                setEmailVerificationPending((prev) =>
                  prev ? { ...prev, welcomeEmailSent: true } : prev,
                );
              }
            })
            .catch(() => {});
        } else {
          try {
            const welcomeRes = await fetch("/api/auth/welcome-email", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ email: cred.user.email ?? email }),
              credentials: "same-origin",
            });
            if (welcomeRes.ok) {
              const welcomeData = (await welcomeRes.json()) as { sent?: boolean };
              welcomeEmailSent = welcomeData.sent === true;
            }
          } catch {
            /* welcome は verification とは別。成否に関わらず確認待ちへ */
          }
        }

        setEmailVerificationPending({
          welcomeEmailSent,
          isFirstVisit: isFirstVisitRegister,
          phase: "sending",
          errorMessage: null,
        });
        if (typeof window !== "undefined") {
          sessionStorage.setItem(EMAIL_VERIFICATION_PENDING_SESSION_KEY, "1");
        }
        const sendResult = await emailVerificationControllerRef.current.send(cred.user);
        if (sendResult.ok) {
          setResendAvailableAtMs(Date.now() + EMAIL_VERIFICATION_RESEND_COOLDOWN_MS);
          setEmailVerificationPending({
            welcomeEmailSent,
            isFirstVisit: isFirstVisitRegister,
            phase: "sent",
            errorMessage: null,
          });
        } else {
          setEmailVerificationPending({
            welcomeEmailSent,
            isFirstVisit: isFirstVisitRegister,
            phase: "error",
            errorMessage: sendResult.message,
          });
        }
        return;
      }
      cred = await signInWithEmailAndPassword(a, email, password);
      syncLjAuthClientCookies({ email: cred.user.email ?? null });
      await fetch("/api/auth/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: cred.user.email ?? "" }),
        credentials: "same-origin",
      }).catch(() => {});
      const signInAdmission = resolvePasswordSignInAdmission(cred.user);
      if (signInAdmission.action === "show_verification_pending") {
        // Do not navigateAfterLogin / product redirect. Do not auto-send verification.
        // Phase restored: this login session has not confirmed a successful send.
        setPendingLogoutError(null);
        setEmailVerificationPending({
          welcomeEmailSent: false,
          isFirstVisit: isFirstVisitRegisterFlow || isFirstVisitEmbedded,
          phase: signInAdmission.phase,
          errorMessage: null,
        });
        return;
      }
      // MISSION 01-A: when verified-auth client sync is ON, wait for lj_session
      // before product navigation. Flag OFF keeps legacy immediate navigate.
      const sessionGate = await ensureVerifiedSessionBeforeProductNavigation(cred.user);
      if (!sessionGate.ok) {
        setError(VERIFIED_SESSION_SYNC_FAILED_MESSAGE);
        return;
      }
      if (browserWantsFullPagePostLoginNavigation()) {
        window.location.assign(new URL(returnTo, window.location.origin).toString());
      } else {
        navigateAfterLogin(returnTo);
      }
    } catch (e) {
      console.error("[login:email]", e);
      setError(pickErrorMessage(e, "メールでの認証に失敗しました。"));
    } finally {
      if (!registerNavLock.current) {
        setBusyEmail(false);
      }
    }
  };

  function readLoginEmailFromForm(): string {
    const input = emailInputRef.current;
    const form = input?.form;
    if (form) {
      return String(new FormData(form).get("email") ?? "").trim();
    }
    return (input?.value ?? "").trim();
  }

  const handlePasswordReset = async () => {
    setError(null);
    setNotice(null);
    setShowResetFeedback(true);
    const email = readLoginEmailFromForm();
    if (!email) {
      setError("先にメールアドレスを入力してください。");
      emailInputRef.current?.focus();
      requestAnimationFrame(() => {
        resetSectionRef.current?.scrollIntoView({ block: "center", behavior: "smooth" });
      });
      return;
    }
    const a = auth();
    if (!a) {
      setError("ログイン機能の準備ができていません。ページを再読み込みしてからお試しください。");
      return;
    }
    setBusyReset(true);
    try {
      await sendLjPasswordResetEmail(a, email);
      setNotice(getPasswordResetSentNotice());
    } catch (e) {
      console.error("[login:password-reset]", e);
      const raw =
        e instanceof Error
          ? e.message
          : typeof e === "object" && e !== null && "message" in e
            ? String((e as { message: unknown }).message)
            : "";
      if (
        raw.includes("auth/user-not-found") ||
        raw.includes("auth/invalid-email") ||
        raw.includes("auth/invalid-login-credentials")
      ) {
        setNotice(getPasswordResetSentNotice());
      } else {
        setError(pickErrorMessage(e, "パスワード再設定メールの送信に失敗しました。"));
      }
    } finally {
      setBusyReset(false);
      requestAnimationFrame(() => {
        resetSectionRef.current?.scrollIntoView({ block: "center", behavior: "smooth" });
      });
    }
  };

  useLayoutEffect(() => {
    if (emailVerificationPending || registrationComplete || authLoading) return;
    if (typeof window === "undefined") return;
    if (user?.emailVerified) {
      sessionStorage.removeItem(EMAIL_VERIFICATION_PENDING_SESSION_KEY);
      return;
    }
    const isFirstVisitSurface = isFirstVisitRegisterFlow || isFirstVisitEmbedded;
    const sessionPendingFlag =
      sessionStorage.getItem(EMAIL_VERIFICATION_PENDING_SESSION_KEY) === "1";
    if (
      !shouldRestoreEmailVerificationPendingUi({
        authLoading,
        user,
        isFirstVisitSurface,
        sessionPendingFlag,
      })
    ) {
      return;
    }
    // Restore from Firebase user and/or signup handoff flag (not sessionStorage alone).
    // Never claim send success — this screen session has not confirmed a send.
    setEmailVerificationPending({
      welcomeEmailSent: false,
      isFirstVisit: isFirstVisitSurface,
      phase: emailVerificationPendingPhaseOnFirebaseRestore(),
      errorMessage: null,
    });
    setPendingLogoutError(null);
  }, [
    authLoading,
    emailVerificationPending,
    isFirstVisitEmbedded,
    isFirstVisitRegisterFlow,
    registrationComplete,
    user,
  ]);

  useEffect(() => {
    if (!emailVerificationPending) return;
    if (Date.now() >= resendAvailableAtMs) return;
    const id = window.setInterval(() => setResendTick((n) => n + 1), 1000);
    return () => window.clearInterval(id);
  }, [emailVerificationPending, resendAvailableAtMs]);

  const completeEmailVerificationPending = useCallback(
    async (welcomeEmailSent: boolean, isFirstVisit: boolean) => {
      if (typeof window !== "undefined") {
        sessionStorage.removeItem(EMAIL_VERIFICATION_PENDING_SESSION_KEY);
      }
      setEmailVerificationPending(null);
      if (isFirstVisit) {
        await navigateAfterFirstVisitRegister(welcomeEmailSent);
        return;
      }
      setRegistrationComplete({ welcomeEmailSent });
    },
    [navigateAfterFirstVisitRegister],
  );

  const handleEmailVerificationCheck = useCallback(async () => {
    if (!emailVerificationPending) return;
    const current = auth()?.currentUser ?? user;
    if (!current) {
      setEmailVerificationPending({
        ...emailVerificationPending,
        phase: "error",
        errorMessage: "セッションの有効期限が切れました。ログインし直してください。",
      });
      return;
    }
    verificationPhaseBeforeCheckRef.current = emailVerificationPending.phase;
    setEmailVerificationPending({
      ...emailVerificationPending,
      phase: "checking",
      errorMessage: null,
    });
    const result = await emailVerificationControllerRef.current.check(current);
    if (result.status === "verified") {
      const sessionGate = await ensureVerifiedSessionBeforeProductNavigation(current);
      if (!sessionGate.ok) {
        setEmailVerificationPending({
          ...emailVerificationPending,
          phase: "error",
          errorMessage: VERIFIED_SESSION_SYNC_FAILED_MESSAGE,
        });
        return;
      }
      await completeEmailVerificationPending(
        emailVerificationPending.welcomeEmailSent,
        emailVerificationPending.isFirstVisit,
      );
      return;
    }
    if (result.status === "pending") {
      const prior = verificationPhaseBeforeCheckRef.current;
      // Still unverified: resume prior phase. Never invent "sent" after restore/error.
      const resumePhase =
        prior === "restored" || prior === "error" || prior === "sent" ? prior : "restored";
      setEmailVerificationPending({
        ...emailVerificationPending,
        phase: resumePhase,
        errorMessage: null,
      });
      setNotice(
        "まだ確認が完了していません。メール内のリンクを開いてから、もう一度チェックしてください。",
      );
      return;
    }
    setEmailVerificationPending({
      ...emailVerificationPending,
      phase: "error",
      errorMessage: result.message,
    });
  }, [completeEmailVerificationPending, emailVerificationPending, user]);

  const handleVerificationPendingLogout = useCallback(async () => {
    if (pendingLogoutBusy) return;
    setPendingLogoutBusy(true);
    setPendingLogoutError(null);
    const result = await runVerificationPendingLogout({
      signOutUser,
      clearPendingUi: () => setEmailVerificationPending(null),
    });
    setPendingLogoutBusy(false);
    if (result === "ok") {
      router.refresh();
      return;
    }
    // Fail-closed: stay on pending; never product-redirect; do not claim signed-out.
    setPendingLogoutError(
      "ログアウトに失敗しました。しばらくしてからもう一度お試しください。",
    );
  }, [pendingLogoutBusy, router, signOutUser]);

  const handleEmailVerificationResend = useCallback(async () => {
    if (!emailVerificationPending) return;
    const current = auth()?.currentUser ?? user;
    if (!current) {
      setEmailVerificationPending({
        ...emailVerificationPending,
        phase: "error",
        errorMessage: "セッションの有効期限が切れました。ログインし直してください。",
      });
      return;
    }
    setEmailVerificationPending({
      ...emailVerificationPending,
      phase: "sending",
      errorMessage: null,
    });
    const sendResult = await emailVerificationControllerRef.current.send(current);
    if (sendResult.ok) {
      setResendAvailableAtMs(Date.now() + EMAIL_VERIFICATION_RESEND_COOLDOWN_MS);
      setEmailVerificationPending({
        ...emailVerificationPending,
        phase: "sent",
        errorMessage: null,
      });
      setNotice(null);
      return;
    }
    setEmailVerificationPending({
      ...emailVerificationPending,
      phase: "error",
      errorMessage: sendResult.message,
    });
  }, [emailVerificationPending, user]);

  const showFullTransitionOverlay =
    !isFirstVisitRegisterFlow &&
    !emailVerificationPending &&
    (fullPagePostLoginPending || oauthReturnHandoffUi || (authLoading && Boolean(user)));

  if (emailVerificationPending) {
    void resendTick;
    const resendDisabled = Date.now() < resendAvailableAtMs;
    return (
      <EmailVerificationPendingPanel
        phase={emailVerificationPending.phase}
        errorMessage={emailVerificationPending.errorMessage}
        resendDisabled={resendDisabled}
        onCheck={() => {
          void handleEmailVerificationCheck();
        }}
        onResend={() => {
          void handleEmailVerificationResend();
        }}
        onLogout={() => {
          void handleVerificationPendingLogout();
        }}
        logoutDisabled={pendingLogoutBusy}
        logoutErrorMessage={pendingLogoutError}
      />
    );
  }

  if (showFullTransitionOverlay) {
    return <PostLoginTransitionOverlay variant="oauth-return" />;
  }

  if (
    isFirstVisitRegisterFlow &&
    !awaitingFirstVisitVerification &&
    (fullPagePostLoginPending ||
      oauthReturnHandoffUi ||
      readFirstVisitFromRegisterFlag() ||
      busyGoogle ||
      busyEmail)
  ) {
    return (
      <FirstVisitResidentCardLoadingPanel layout={isFirstVisitEmbedded ? "page" : "page"} />
    );
  }

  if (registrationComplete) {
    return (
      <RegistrationCompletePanel
        welcomeEmailSent={registrationComplete.welcomeEmailSent}
        variant={isFirstVisitLoghouseReturnTo(returnTo) ? "firstVisitResident" : "default"}
        onGoMyPage={() => {
          void (async () => {
            const firebaseUser = auth()?.currentUser ?? user;
            const sessionGate =
              await ensureVerifiedSessionBeforeProductNavigation(firebaseUser);
            if (!sessionGate.ok) {
              setError(VERIFIED_SESSION_SYNC_FAILED_MESSAGE);
              return;
            }
            if (isFirstVisitLoghouseReturnTo(returnTo)) {
              beginFirstVisitRegisterHandoff();
            }
            if (browserWantsFullPagePostLoginNavigation()) {
              window.location.assign(postRegisterDestination);
            } else {
              router.push(postRegisterDestination);
              router.refresh();
            }
          })();
        }}
      />
    );
  }

  if (isAlreadySignedIn) {
    return <AlreadyLoggedInPanel />;
  }

  if (authLoading) {
    if (
      isFirstVisitRegisterFlow &&
      (readFirstVisitFromRegisterFlag() ||
        oauthReturnHandoffUi ||
        readLoginOAuthReturnLikely() ||
        busyGoogle ||
        busyEmail)
    ) {
      return (
        <FirstVisitResidentCardLoadingPanel layout={isFirstVisitEmbedded ? "page" : "card"} />
      );
    }
    if (isFirstVisitRegisterFlow) {
      return null;
    }
    return (
      <OwlLoadingPanel
        layout="card"
        label="Googleの認証を確認しています…"
        hint={`アカウントを選んだあと、まずこの画面のまま少しお待ちください。すぐに${LOG_HOUSE_GO_LABEL}。`}
      />
    );
  }

  if (isFirstVisitEmbedded) {
    return (
      <div className="space-y-5">
        <div>
          <h1 className={firstVisitResidentRegistrationTitleClass}>
            {FIRST_VISIT_RESIDENT_REGISTRATION_TITLE}
          </h1>
          <p className={firstVisitResidentRegistrationSupplementClass}>
            {FIRST_VISIT_RESIDENT_REGISTRATION_FORM_SUPPLEMENT}
          </p>
        </div>

        {(error || notice) ? (
          <div ref={feedbackRef} className="space-y-2">
            {error ? <div className={mobileReadable.error}>{error}</div> : null}
            {notice ? (
              <div className={mobileReadable.notice} role="status" aria-live="polite">
                {notice}
              </div>
            ) : null}
          </div>
        ) : null}

        <form
          className="space-y-4"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void handleEmailSubmit(new FormData(e.currentTarget), "register");
          }}
        >
          <label className={firstVisitResidentRegistrationLabelClass}>
            メールアドレス
            <input
              ref={emailInputRef}
              name="email"
              type="email"
              inputMode="email"
              autoComplete="email"
              defaultValue=""
              className={firstVisitResidentRegistrationInputClass}
            />
          </label>
          <label className={firstVisitResidentRegistrationLabelClass}>
            パスワード
            <div className="relative mt-1.5">
              <input
                name="password"
                type={showPassword ? "text" : "password"}
                autoComplete="new-password"
                defaultValue=""
                className={`${firstVisitResidentRegistrationInputClass} pr-16`}
              />
              <button
                type="button"
                aria-label={showPassword ? "パスワードを隠す" : "パスワードを表示"}
                className="absolute right-2 top-1/2 min-h-[44px] -translate-y-1/2 rounded-lg px-2 text-sm font-medium text-stone-600 hover:bg-stone-100 hover:text-stone-900"
                onClick={() => setShowPassword((prev) => !prev)}
              >
                {showPassword ? "隠す" : "表示"}
              </button>
            </div>
          </label>
          <button
            type="submit"
            disabled={busyEmail}
            className={firstVisitResidentRegistrationSubmitClass}
          >
            {busyEmail ? (
              <OwlLoadingInline label="住民登録しています…" size="sm" />
            ) : (
              FIRST_VISIT_RESIDENT_REGISTRATION_LOGIN_BUTTON
            )}
          </button>
        </form>

        <p className="border-t border-stone-100 pt-4 text-center text-xs leading-relaxed text-stone-500">
          <Link
            href={buildLoginHref(FIRST_VISIT_ROUTES.loghouse, "login")}
            className={firstVisitResidentRegistrationExistingLinkClass}
          >
            {FIRST_VISIT_RESIDENT_REGISTRATION_EXISTING_LOGIN_LINK}
          </Link>
        </p>
      </div>
    );
  }

  return (
    <div
      className={
        isFirstVisitEmbedded
          ? "space-y-5"
          : "mx-auto max-w-md space-y-6 rounded-xl border border-stone-200 bg-white p-6 shadow-sm sm:p-7"
      }
    >
      <div>
        <div className="flex items-center gap-2">
          <h1 className={mobileReadable.pageTitle}>
            {isFirstVisitRegisterFlow
              ? FIRST_VISIT_RESIDENT_REGISTRATION_TITLE
              : isRegisterFlow
                ? "アカウント作成"
                : "ログイン"}
          </h1>
          {!isFirstVisitEmbedded ? (
            <InlineHelpButton
              ariaLabel={
                isFirstVisitRegisterFlow
                  ? "森の住民登録の説明"
                  : isRegisterFlow
                    ? "アカウント作成の説明"
                    : "ログインの説明"
              }
            >
              {isFirstVisitRegisterFlow ? (
                <>
                  <p>ログハウスを建てる前に、森の住民登録（アカウント作成）を行います。</p>
                  <p className="mt-1.5">登録後はログハウス建築の案内へ進みます。</p>
                  {LOGIN_BROWSER_HELP}
                </>
              ) : isRegisterFlow ? (
                <>
                  <p>ログイン後は、無料鑑定の入力画面へ進みます。</p>
                  {LOGIN_BROWSER_HELP}
                </>
              ) : (
                <>
                  <p>ログイン後は、{LOG_HOUSE_SHORT_LABEL}（またはアクセスしようとしていたページ）へ移動します。</p>
                  {LOGIN_BROWSER_HELP}
                </>
              )}
            </InlineHelpButton>
          ) : null}
        </div>
        <p className={`mt-2 whitespace-pre-line ${mobileReadable.bodyMuted}`}>
          {isFirstVisitRegisterFlow
            ? `${FIRST_VISIT_RESIDENT_REGISTRATION_OWL_QUOTE}\n\n${FIRST_VISIT_RESIDENT_REGISTRATION_SUPPLEMENT}`
            : isRegisterFlow
              ? "無料鑑定へ進むために、アカウントを作成します。作成後はお名前と生年月日の入力画面へ進みます。"
              : "登録済みの方は、メールアドレスとパスワードでログインしてください。"}
        </p>
        {isFirstVisitRegisterFlow ? (
          <p className={`mt-2 ${mobileReadable.helperMuted}`}>
            {FIRST_VISIT_RESIDENT_REGISTRATION_NOTE}
          </p>
        ) : null}
      </div>

      {inAppBrowserWarning ? (
        <div
          className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-3 text-base leading-[1.6] text-amber-950"
          role="alert"
        >
          <p className="font-semibold">Google ログインの前に</p>
          <p className="mt-2">{inAppBrowserWarning}</p>
          <p className="mt-2 text-sm">
            下のメールアドレスとパスワードでの登録・ログインは、このままお試しいただけます。
          </p>
        </div>
      ) : null}

      {showGoogleReturnBanner ? (
        <div
          key={oauthReturnSurface}
          className="rounded-lg border border-violet-300 bg-violet-50 px-3 py-3 text-base leading-[1.6] text-violet-950"
          role="status"
          aria-live="polite"
        >
          <p className="font-semibold">Google の認証から戻ってきました</p>
          <p className="mt-2">
            このあと自動で進まない場合、しばらくすると下に案内が出ることがあります。LINE
            などのアプリ内ブラウザのときは、Safari で同じ URL を開き直してからもう一度お試しください。
          </p>
        </div>
      ) : null}

      {(error || notice) ? (
        <div ref={feedbackRef} className="space-y-2">
          {error ? (
            <>
              <div className={mobileReadable.error}>{error}</div>
              <button
                type="button"
                className={`${mobileReadable.link} font-medium`}
                onClick={() => {
                  setError(null);
                  setOauthReturnHandoffUi(false);
                  clearGoogleOAuthRedirectFlow();
                }}
              >
                メッセージを閉じる
              </button>
            </>
          ) : null}
          {notice ? (
            <div className={mobileReadable.notice} role="status" aria-live="polite">
              {notice}
            </div>
          ) : null}
        </div>
      ) : null}

      <button
        type="button"
        disabled={busyGoogle}
        onClick={() => void handleGoogle()}
        className={`flex w-full items-center justify-center gap-2 rounded-lg border border-stone-300 bg-white px-4 py-2.5 ${mobileReadable.buttonSecondary}`}
      >
        {busyGoogle ? (
          <OwlLoadingInline label="Google に接続しています…" size="sm" />
        ) : (
          "Google で続ける"
        )}
      </button>

      {busyGoogle ? (
        <div
          className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-3 text-base font-medium leading-[1.6] text-amber-950"
          role="status"
          aria-live="polite"
        >
          Google に接続しています。この表示がすぐ消える場合は、画面下の「ポップアップを許可」や、メール欄へフォーカスが移っただけのことがあります。いったん上のボタンをもう一度押してください。
        </div>
      ) : null}

      <div className="relative text-center text-sm text-stone-400">
        <span className="relative z-10 bg-white px-2">または</span>
        <span className="absolute inset-x-0 top-1/2 z-0 h-px bg-stone-200" aria-hidden />
      </div>

      <form
        className="space-y-3"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void handleEmailSubmit(new FormData(e.currentTarget), isRegisterFlow ? "register" : "login");
        }}
      >
        <label className={`block ${mobileReadable.label}`}>
          メールアドレス
          <input
            ref={emailInputRef}
            name="email"
            type="email"
            inputMode="email"
            autoComplete="email"
            defaultValue=""
            className={mobileReadable.input}
          />
        </label>
        <p className={mobileReadable.helper}>
          メールアドレスはログインと大切なお知らせのために使用します。
          <br />
          販促目的のメール配信には使用しません。
        </p>
        <label className={`block ${mobileReadable.label}`}>
          パスワード
          <div className="relative mt-1">
            <input
              name="password"
              type={showPassword ? "text" : "password"}
              autoComplete={isRegisterFlow ? "new-password" : "current-password"}
              defaultValue=""
              className={`${mobileReadable.input} pr-16`}
            />
            <button
              type="button"
              aria-label={showPassword ? "パスワードを隠す" : "パスワードを表示"}
              className="absolute right-2 top-1/2 min-h-[44px] -translate-y-1/2 rounded px-2 text-sm font-medium text-stone-600 hover:bg-stone-100 hover:text-stone-900"
              onClick={() => setShowPassword((prev) => !prev)}
            >
              {showPassword ? "隠す" : "表示"}
            </button>
          </div>
        </label>
        {isRegisterFlow ? (
          <button
            type="submit"
            disabled={busyEmail}
            className={mobileReadable.buttonPrimary}
          >
            {busyEmail ? (
              <OwlLoadingInline
                label={isFirstVisitRegisterFlow ? "住民登録しています…" : "登録しています…"}
                size="sm"
              />
            ) : isFirstVisitEmbedded || isFirstVisitRegisterFlow ? (
              FIRST_VISIT_RESIDENT_REGISTRATION_LOGIN_BUTTON
            ) : (
              "新規登録（次に生年月日入力）"
            )}
          </button>
        ) : (
          <button
            type="submit"
            disabled={busyEmail}
            className={mobileReadable.buttonPrimary}
          >
            {busyEmail ? (
              <OwlLoadingInline label="ログインしています…" size="sm" />
            ) : (
              "ログイン"
            )}
          </button>
        )}
        <p className={mobileReadable.helperMuted}>
          Enterキーで送信した場合は「
          {isFirstVisitRegisterFlow ? "住民登録" : isRegisterFlow ? "新規登録" : "ログイン"}
          」として処理されます。
        </p>
        <p className={`text-center ${mobileReadable.helper}`}>
          {isRegisterFlow ? (
            <>
              <Link
                href={
                  isFirstVisitRegisterFlow
                    ? buildLoginHref(FIRST_VISIT_ROUTES.kantei, "login")
                    : buildLoginHref("/orders")
                }
                className={mobileReadable.link}
              >
                すでにアカウントをお持ちの方はログイン
              </Link>
              <span className="mx-2 text-stone-300" aria-hidden>
                |
              </span>
              <Link href={buildLoginHref("/orders")} className={mobileReadable.link}>
                パスワードを忘れた方
              </Link>
            </>
          ) : (
            <Link href={FIRST_VISIT_ROUTES.pathGuide} className={mobileReadable.link}>
              はじめての方はこちら
            </Link>
          )}
        </p>
      </form>

      <div ref={resetSectionRef} className="space-y-2 border-t border-stone-100 pt-4">
          {showResetFeedback && error ? (
            <div className={mobileReadable.error} role="alert">
              {error}
            </div>
          ) : null}
          {showResetFeedback && notice ? (
            <div className={mobileReadable.notice} role="status" aria-live="polite">
              {notice}
            </div>
          ) : null}
          <button
            type="button"
            disabled={busyReset || busyEmail}
            className={mobileReadable.buttonSecondary}
            onClick={() => void handlePasswordReset()}
          >
            {busyReset ? "再設定メールを送信中…" : "パスワード再設定メールを送る"}
          </button>
          <p className={mobileReadable.helperMuted}>
            上のメールアドレス宛に、パスワード再設定用のリンクを送ります。
        </p>
      </div>

      <p className={`text-center ${mobileReadable.bodyMuted}`}>
        <Link href="/" className={mobileReadable.link}>
          トップへ戻る
        </Link>
      </p>
    </div>
  );
}
