import { describe, expect, it } from "vitest";

import {
  isUnverifiedPasswordUser,
  resolveFirstVisitRegisterAdmission,
  resolveResidentCardAdmission,
  shouldAutoPostForestResidentCard,
  shouldRestoreEmailVerificationPendingUi,
} from "@/lib/onboarding/firstVisitWizard/emailVerificationAdmission";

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

  it("signed-out shows register UI; sessionStorage-only restore needs password unverified", () => {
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
        user: user({ emailVerified: false }),
        isFirstVisitSurface: false,
        sessionPendingFlag: true,
      }),
    ).toBe(true);
    expect(
      shouldRestoreEmailVerificationPendingUi({
        authLoading: false,
        user: user({ emailVerified: false, providers: ["google.com"] }),
        isFirstVisitSurface: false,
        sessionPendingFlag: true,
      }),
    ).toBe(false);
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
  });
});
