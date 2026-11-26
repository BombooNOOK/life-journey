import { describe, expect, it } from "vitest";

import {
  isUnverifiedPasswordUser,
  resolveFirstVisitRegisterAdmission,
  resolvePasswordSignInAdmission,
  resolveResidentCardAdmission,
  shouldAutoPostForestResidentCard,
  shouldRestoreEmailVerificationPendingUi,
  shouldShowAlreadyLoggedInPanel,
} from "@/lib/onboarding/firstVisitWizard/emailVerificationAdmission";
import { emailVerificationPendingPhaseOnFirebaseRestore } from "@/lib/auth/emailVerificationPendingUi";
import { readFileSync } from "node:fs";
import { join } from "node:path";

function user(overrides: {
  emailVerified: boolean;
  providers?: string[];
}) {
  return {
    emailVerified: overrides.emailVerified,
    providerData: (overrides.providers ?? ["password"]).map((providerId) => ({
      providerId,
    })),
  };
}

describe("emailVerificationAdmission", () => {
  it("A: password + emailVerified=false on register → no resident-card redirect", () => {
    expect(
      resolveFirstVisitRegisterAdmission({
        authLoading: false,
        user: user({ emailVerified: false, providers: ["password"] }),
        isLoggedIn: true,
      }),
    ).toBe("show_verification_pending");
  });

  it("B: password + emailVerified=false → verification pending restore on first-visit", () => {
    expect(
      shouldRestoreEmailVerificationPendingUi({
        authLoading: false,
        user: user({ emailVerified: false }),
        isFirstVisitSurface: true,
        sessionPendingFlag: false,
      }),
    ).toBe(true);
  });

  it("C: password + emailVerified=true → resident-card flow allowed", () => {
    expect(
      resolveFirstVisitRegisterAdmission({
        authLoading: false,
        user: user({ emailVerified: true }),
        isLoggedIn: true,
      }),
    ).toBe("redirect_ready");
    expect(
      resolveResidentCardAdmission({
        authLoading: false,
        authSettling: false,
        user: user({ emailVerified: true }),
        isLoggedIn: true,
        hasRegisterHandoff: false,
      }),
    ).toBe("allow_onboarding");
    expect(
      shouldAutoPostForestResidentCard({
        authLoading: false,
        user: user({ emailVerified: true }),
        isLoggedIn: true,
      }),
    ).toBe(true);
  });

  it("D: Google/federated existing valid user → flow preserved", () => {
    const google = user({ emailVerified: true, providers: ["google.com"] });
    expect(isUnverifiedPasswordUser(google)).toBe(false);
    expect(
      resolveFirstVisitRegisterAdmission({
        authLoading: false,
        user: google,
        isLoggedIn: true,
      }),
    ).toBe("redirect_ready");
    expect(
      shouldAutoPostForestResidentCard({
        authLoading: false,
        user: google,
        isLoggedIn: true,
      }),
    ).toBe(true);
  });

  it("D2: Google unverified is not blocked as password pending", () => {
    const google = user({ emailVerified: false, providers: ["google.com"] });
    expect(isUnverifiedPasswordUser(google)).toBe(false);
    expect(
      resolveFirstVisitRegisterAdmission({
        authLoading: false,
        user: google,
        isLoggedIn: true,
      }),
    ).toBe("redirect_ready");
  });

  it("E: auth loading/unresolved → redirect NO", () => {
    expect(
      resolveFirstVisitRegisterAdmission({
        authLoading: true,
        user: null,
        isLoggedIn: false,
      }),
    ).toBe("loading");
    expect(
      resolveResidentCardAdmission({
        authLoading: true,
        authSettling: false,
        user: null,
        isLoggedIn: false,
        hasRegisterHandoff: true,
      }),
    ).toBe("loading");
    expect(
      shouldAutoPostForestResidentCard({
        authLoading: true,
        user: null,
        isLoggedIn: false,
      }),
    ).toBe(false);
  });

  it("F: unverified password + resident-card direct entry → admission NO", () => {
    expect(
      resolveResidentCardAdmission({
        authLoading: false,
        authSettling: false,
        user: user({ emailVerified: false }),
        isLoggedIn: true,
        hasRegisterHandoff: true,
      }),
    ).toBe("block_unverified_password");
  });

  it("G: unverified password → auto POST NO", () => {
    expect(
      shouldAutoPostForestResidentCard({
        authLoading: false,
        user: user({ emailVerified: false }),
        isLoggedIn: true,
      }),
    ).toBe(false);
  });

  it("H: verified user → auto POST YES", () => {
    expect(
      shouldAutoPostForestResidentCard({
        authLoading: false,
        user: user({ emailVerified: true }),
        isLoggedIn: true,
      }),
    ).toBe(true);
  });

  it("signed-out shows register UI; Google unverified never restores as password pending", () => {
    expect(
      resolveFirstVisitRegisterAdmission({
        authLoading: false,
        user: null,
        isLoggedIn: false,
      }),
    ).toBe("show_register_ui");
    expect(
      shouldRestoreEmailVerificationPendingUi({
        authLoading: false,
        user: null,
        isFirstVisitSurface: false,
        sessionPendingFlag: true,
      }),
    ).toBe(false);
    expect(
      shouldRestoreEmailVerificationPendingUi({
        authLoading: false,
        user: user({ emailVerified: false, providers: ["google.com"] }),
        isFirstVisitSurface: false,
        sessionPendingFlag: true,
      }),
    ).toBe(false);
  });

  it("F: normal /login + unverified password + no sessionStorage flag → restore YES", () => {
    expect(
      shouldRestoreEmailVerificationPendingUi({
        authLoading: false,
        user: user({ emailVerified: false }),
        isFirstVisitSurface: false,
        sessionPendingFlag: false,
      }),
    ).toBe(true);
  });

  it("G: signed-out → pending restore NO", () => {
    expect(
      shouldRestoreEmailVerificationPendingUi({
        authLoading: false,
        user: null,
        isFirstVisitSurface: false,
        sessionPendingFlag: false,
      }),
    ).toBe(false);
  });

  it("A/B/I: password signIn unverified → pending restored, no product complete", () => {
    const admission = resolvePasswordSignInAdmission(
      user({ emailVerified: false, providers: ["password"] }),
    );
    expect(admission).toEqual({
      action: "show_verification_pending",
      phase: "restored",
    });
    expect(admission.action === "show_verification_pending" && admission.phase).toBe(
      "restored",
    );
    expect(emailVerificationPendingPhaseOnFirebaseRestore()).toBe("restored");
    expect(emailVerificationPendingPhaseOnFirebaseRestore()).not.toBe("sent");
  });

  it("D: password signIn verified → complete_login", () => {
    expect(
      resolvePasswordSignInAdmission(user({ emailVerified: true, providers: ["password"] })),
    ).toEqual({ action: "complete_login" });
  });

  it("E: Google/federated signIn → complete_login even if emailVerified=false", () => {
    expect(
      resolvePasswordSignInAdmission(
        user({ emailVerified: false, providers: ["google.com"] }),
      ),
    ).toEqual({ action: "complete_login" });
  });

  it("C: unverified password → AlreadyLoggedInPanel NO", () => {
    expect(
      shouldShowAlreadyLoggedInPanel({
        authLoading: false,
        user: user({ emailVerified: false }),
        hasSignedInSignal: true,
        oauthReturnHandoffUi: false,
      }),
    ).toBe(false);
  });

  it("verified / federated → AlreadyLoggedInPanel YES when signed-in signal", () => {
    expect(
      shouldShowAlreadyLoggedInPanel({
        authLoading: false,
        user: user({ emailVerified: true }),
        hasSignedInSignal: true,
        oauthReturnHandoffUi: false,
      }),
    ).toBe(true);
    expect(
      shouldShowAlreadyLoggedInPanel({
        authLoading: false,
        user: user({ emailVerified: false, providers: ["google.com"] }),
        hasSignedInSignal: true,
        oauthReturnHandoffUi: false,
      }),
    ).toBe(true);
  });

  it("auth loading / signed-out → AlreadyLoggedInPanel matches prior cookie UX", () => {
    // Cookie-only while loading: still may show panel (verified path); unverified flips off once user resolves.
    expect(
      shouldShowAlreadyLoggedInPanel({
        authLoading: true,
        user: null,
        hasSignedInSignal: true,
        oauthReturnHandoffUi: false,
      }),
    ).toBe(true);
    expect(
      shouldShowAlreadyLoggedInPanel({
        authLoading: false,
        user: null,
        hasSignedInSignal: false,
        oauthReturnHandoffUi: false,
      }),
    ).toBe(false);
  });

  it("H: restored phase helper never upgrades to sent", () => {
    expect(emailVerificationPendingPhaseOnFirebaseRestore()).toBe("restored");
  });

  it("J: pending panel source exposes logout escape with FOREST_LEAVE_LABEL", () => {
    const panelSrc = readFileSync(
      join(process.cwd(), "src/components/auth/AuthSessionPanels.tsx"),
      "utf8",
    );
    const pendingBlock = panelSrc.slice(
      panelSrc.indexOf("export function EmailVerificationPendingPanel"),
    );
    expect(pendingBlock).toContain("onLogout");
    expect(pendingBlock).toContain("FOREST_LEAVE_LABEL");
    expect(pendingBlock).toContain("{FOREST_LEAVE_LABEL}");
  });

  it("A/I: LoginClient password signIn guards navigateAfterLogin for unverified", () => {
    const src = readFileSync(join(process.cwd(), "src/app/login/LoginClient.tsx"), "utf8");
    expect(src).toContain("resolvePasswordSignInAdmission");
    expect(src).toContain('action === "show_verification_pending"');
    expect(src).toContain("runVerificationPendingLogout");
    expect(src).toContain("ensureVerifiedSessionBeforeProductNavigation");
    // Unverified branch must set restored pending before any navigateAfterLogin in that path.
    const signInIdx = src.indexOf("signInWithEmailAndPassword");
    const admissionIdx = src.indexOf("resolvePasswordSignInAdmission", signInIdx);
    const navigateIdx = src.indexOf("navigateAfterLogin(returnTo)", admissionIdx);
    const pendingIdx = src.indexOf("show_verification_pending", admissionIdx);
    const sessionGateIdx = src.indexOf(
      "ensureVerifiedSessionBeforeProductNavigation(cred.user)",
      admissionIdx,
    );
    expect(admissionIdx).toBeGreaterThan(signInIdx);
    expect(pendingIdx).toBeGreaterThan(admissionIdx);
    expect(navigateIdx).toBeGreaterThan(pendingIdx);
    // MISSION 01-A: verified-session gate sits after pending branch, before navigate.
    expect(sessionGateIdx).toBeGreaterThan(pendingIdx);
    expect(navigateIdx).toBeGreaterThan(sessionGateIdx);
  });

  /**
   * K: the helpers never receive a PII argument by design, so "no PII leak"
   * is verified as: given a user-like object that carries sensitive fields
   * (as the real Firebase User does), every helper returns only closed-set
   * decisions and never echoes any input value. Adding e.g. `email` to a
   * return value, or returning the user object, fails this test.
   */
  it("K: helper results are closed-set decisions that never echo user input", () => {
    const secrets = {
      email: "k-secret-actor@example.invalid",
      uid: "k-secret-uid-0001",
      accessToken: "k-secret-token-0001",
      refreshToken: "k-secret-refresh-0001",
      displayName: "k-secret-name",
    };
    const firebaseLikeUser = {
      ...secrets,
      emailVerified: false,
      providerData: [{ providerId: "password", ...secrets }],
      stsTokenManager: { accessToken: secrets.accessToken },
      lastError: new Error(secrets.accessToken),
    };

    const results: unknown[] = [
      resolveFirstVisitRegisterAdmission({
        authLoading: false,
        user: firebaseLikeUser,
        isLoggedIn: true,
      }),
      resolveResidentCardAdmission({
        authLoading: false,
        authSettling: false,
        user: firebaseLikeUser,
        isLoggedIn: true,
        hasRegisterHandoff: true,
      }),
      shouldAutoPostForestResidentCard({
        authLoading: false,
        user: firebaseLikeUser,
        isLoggedIn: true,
      }),
      shouldRestoreEmailVerificationPendingUi({
        authLoading: false,
        user: firebaseLikeUser,
        isFirstVisitSurface: true,
        sessionPendingFlag: false,
      }),
      isUnverifiedPasswordUser(firebaseLikeUser),
      resolvePasswordSignInAdmission(firebaseLikeUser),
      shouldShowAlreadyLoggedInPanel({
        authLoading: false,
        user: firebaseLikeUser,
        hasSignedInSignal: true,
        oauthReturnHandoffUi: false,
      }),
    ];

    const allowedDecisions = new Set<unknown>([
      "loading",
      "show_register_ui",
      "show_verification_pending",
      "redirect_ready",
      "allow_onboarding",
      "block_unverified_password",
      "await_auth",
      "redirect_login",
      true,
      false,
    ]);

    for (const result of results) {
      if (typeof result === "object" && result !== null) {
        const serialized = JSON.stringify(result) ?? "";
        for (const secret of Object.values(secrets)) {
          expect(serialized).not.toContain(secret);
        }
        expect(serialized).not.toMatch(/@/);
        expect(
          result &&
            typeof result === "object" &&
            "action" in result &&
            (result.action === "complete_login" ||
              result.action === "show_verification_pending"),
        ).toBe(true);
        continue;
      }
      expect(allowedDecisions.has(result)).toBe(true);
      const serialized = JSON.stringify(result) ?? "";
      for (const secret of Object.values(secrets)) {
        expect(serialized).not.toContain(secret);
      }
      expect(serialized).not.toMatch(/@/);
    }

    // The sensitive fields still drove a real decision (not silently ignored).
    expect(results[0]).toBe("show_verification_pending");
    expect(results[1]).toBe("block_unverified_password");
    expect(results[2]).toBe(false);
    expect(results[3]).toBe(true);
    expect(results[4]).toBe(true);
    expect(results[5]).toEqual({
      action: "show_verification_pending",
      phase: "restored",
    });
    expect(results[6]).toBe(false);
  });
});
