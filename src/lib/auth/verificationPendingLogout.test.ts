import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  clearEmailVerificationPendingSessionFlag,
  runVerificationPendingLogout,
  shouldNavigateToProductAfterPendingLogoutFailure,
} from "@/lib/auth/verificationPendingLogout";
import { EMAIL_VERIFICATION_PENDING_SESSION_KEY } from "@/lib/auth/emailVerificationFlow";

function installMemorySessionStorage() {
  const store = new Map<string, string>();
  const memory: Storage = {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return [...store.keys()][index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
  vi.stubGlobal("sessionStorage", memory);
  return memory;
}

describe("verificationPendingLogout", () => {
  beforeEach(() => {
    installMemorySessionStorage();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("J/K: logout calls existing signOutUser and clears pending on success", async () => {
    sessionStorage.setItem(EMAIL_VERIFICATION_PENDING_SESSION_KEY, "1");
    const signOutUser = vi.fn(async () => undefined);
    const clearPendingUi = vi.fn();

    const result = await runVerificationPendingLogout({
      signOutUser,
      clearPendingUi,
    });

    expect(result).toBe("ok");
    expect(signOutUser).toHaveBeenCalledTimes(1);
    expect(clearPendingUi).toHaveBeenCalledTimes(1);
    expect(sessionStorage.getItem(EMAIL_VERIFICATION_PENDING_SESSION_KEY)).toBeNull();
  });

  it("L: clearEmailVerificationPendingSessionFlag removes signup flag only", () => {
    sessionStorage.setItem(EMAIL_VERIFICATION_PENDING_SESSION_KEY, "1");
    sessionStorage.setItem("other", "keep");
    clearEmailVerificationPendingSessionFlag();
    expect(sessionStorage.getItem(EMAIL_VERIFICATION_PENDING_SESSION_KEY)).toBeNull();
    expect(sessionStorage.getItem("other")).toBe("keep");
  });

  it("M: logout failure does not clear pending or claim product redirect", async () => {
    sessionStorage.setItem(EMAIL_VERIFICATION_PENDING_SESSION_KEY, "1");
    const signOutUser = vi.fn(async () => {
      throw new Error("network");
    });
    const clearPendingUi = vi.fn();

    const result = await runVerificationPendingLogout({
      signOutUser,
      clearPendingUi,
    });

    expect(result).toBe("failed");
    expect(clearPendingUi).not.toHaveBeenCalled();
    expect(sessionStorage.getItem(EMAIL_VERIFICATION_PENDING_SESSION_KEY)).toBe("1");
    expect(shouldNavigateToProductAfterPendingLogoutFailure()).toBe(false);
  });

  it("R: logout helpers do not echo raw errors into result", async () => {
    const secret = "raw-secret-token-xyz@example.invalid";
    const result = await runVerificationPendingLogout({
      signOutUser: async () => {
        throw new Error(secret);
      },
      clearPendingUi: () => undefined,
    });
    expect(result).toBe("failed");
    expect(JSON.stringify(result)).not.toContain(secret);
    expect(JSON.stringify(result)).not.toMatch(/@/);
  });
});
