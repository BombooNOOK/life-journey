import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { sendEmailVerificationMock } = vi.hoisted(() => ({
  sendEmailVerificationMock: vi.fn(),
}));

vi.mock("firebase/auth", () => ({
  sendEmailVerification: sendEmailVerificationMock,
}));

import {
  getEmailVerificationActionCodeSettings,
  sendLjEmailVerification,
} from "@/lib/auth/sendEmailVerificationSafe";

function mockUser(): import("firebase/auth").User {
  return { uid: "test-uid" } as import("firebase/auth").User;
}

function firebaseError(code: string, message = code) {
  return Object.assign(new Error(message), { code });
}

describe("sendEmailVerificationSafe", () => {
  const originalWindow = globalThis.window;
  const originalAppUrl = process.env.NEXT_PUBLIC_APP_URL;

  beforeEach(() => {
    sendEmailVerificationMock.mockReset();
    sendEmailVerificationMock.mockResolvedValue(undefined);
    process.env.NEXT_PUBLIC_APP_URL = undefined;
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: {
        location: { origin: "https://preview.example.test" },
      },
    });
  });

  afterEach(() => {
    process.env.NEXT_PUBLIC_APP_URL = originalAppUrl;
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: originalWindow,
    });
  });

  it("A: primary success uses ActionCodeSettings and calls Firebase once", async () => {
    const user = mockUser();
    await sendLjEmailVerification(user);
    expect(sendEmailVerificationMock).toHaveBeenCalledTimes(1);
    expect(sendEmailVerificationMock).toHaveBeenCalledWith(user, {
      url: "https://preview.example.test/login",
      handleCodeInApp: false,
    });
  });

  it("B: unauthorized-continue-uri fails with exactly one Firebase call", async () => {
    sendEmailVerificationMock.mockRejectedValueOnce(
      firebaseError("auth/unauthorized-continue-uri"),
    );
    await expect(sendLjEmailVerification(mockUser())).rejects.toMatchObject({
      code: "auth/unauthorized-continue-uri",
    });
    expect(sendEmailVerificationMock).toHaveBeenCalledTimes(1);
  });

  it("C: unauthorized-domain fails with exactly one Firebase call", async () => {
    sendEmailVerificationMock.mockRejectedValueOnce(
      firebaseError("auth/unauthorized-domain"),
    );
    await expect(sendLjEmailVerification(mockUser())).rejects.toMatchObject({
      code: "auth/unauthorized-domain",
    });
    expect(sendEmailVerificationMock).toHaveBeenCalledTimes(1);
  });

  it("D: invalid-continue-uri fails with exactly one Firebase call", async () => {
    sendEmailVerificationMock.mockRejectedValueOnce(
      firebaseError("auth/invalid-continue-uri"),
    );
    await expect(sendLjEmailVerification(mockUser())).rejects.toMatchObject({
      code: "auth/invalid-continue-uri",
    });
    expect(sendEmailVerificationMock).toHaveBeenCalledTimes(1);
  });

  it("E: too-many-requests fails with exactly one Firebase call", async () => {
    sendEmailVerificationMock.mockRejectedValueOnce(
      firebaseError("auth/too-many-requests", "Quota exceeded for secret@example.com"),
    );
    await expect(sendLjEmailVerification(mockUser())).rejects.toMatchObject({
      code: "auth/too-many-requests",
    });
    expect(sendEmailVerificationMock).toHaveBeenCalledTimes(1);
  });

  it("F: network error fails with exactly one Firebase call", async () => {
    sendEmailVerificationMock.mockRejectedValueOnce(
      firebaseError("auth/network-request-failed"),
    );
    await expect(sendLjEmailVerification(mockUser())).rejects.toMatchObject({
      code: "auth/network-request-failed",
    });
    expect(sendEmailVerificationMock).toHaveBeenCalledTimes(1);
  });

  it("G: one helper invocation → max Firebase call = 1 (even on continue-uri)", async () => {
    sendEmailVerificationMock.mockRejectedValueOnce(
      firebaseError("auth/unauthorized-continue-uri"),
    );
    await expect(sendLjEmailVerification(mockUser())).rejects.toBeTruthy();
    expect(sendEmailVerificationMock).toHaveBeenCalledTimes(1);
  });

  it("H: ActionCodeSettings shape preserved from current origin", () => {
    expect(getEmailVerificationActionCodeSettings()).toEqual({
      url: "https://preview.example.test/login",
      handleCodeInApp: false,
    });
  });
});
