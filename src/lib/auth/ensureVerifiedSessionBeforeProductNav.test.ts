import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  ensureVerifiedSessionBeforeProductNavigation,
  VERIFIED_SESSION_SYNC_FAILED_MESSAGE,
} from "@/lib/auth/ensureVerifiedSessionBeforeProductNav";
import {
  createVerifiedAuthSessionSyncController,
  resetVerifiedAuthSessionSyncControllerForTests,
  type VerifiedAuthSessionUser,
} from "@/lib/auth/syncVerifiedAuthSession";

function mockUser(
  uid: string,
  getIdToken: () => Promise<string>,
): VerifiedAuthSessionUser {
  return { uid, getIdToken };
}

describe("ensureVerifiedSessionBeforeProductNavigation", () => {
  beforeEach(() => {
    resetVerifiedAuthSessionSyncControllerForTests();
  });

  it("flag OFF → ok skipped_flag_off, no fetch", async () => {
    const fetchImpl = vi.fn();
    const result = await ensureVerifiedSessionBeforeProductNavigation(
      mockUser("u1", async () => "tok"),
      {
        getAvailability: () => ({ allowed: false, reason: "disabled" }),
        syncDeps: { fetchImpl, getAvailability: () => ({ allowed: false, reason: "disabled" }) },
      },
    );
    expect(result).toEqual({ ok: true, mode: "skipped_flag_off" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("unavailable → ok skipped_unavailable, no fetch", async () => {
    const fetchImpl = vi.fn();
    const result = await ensureVerifiedSessionBeforeProductNavigation(
      mockUser("u1", async () => "tok"),
      {
        getAvailability: () => ({ allowed: false, reason: "unavailable" }),
        syncDeps: {
          fetchImpl,
          getAvailability: () => ({ allowed: false, reason: "unavailable" }),
        },
      },
    );
    expect(result).toEqual({ ok: true, mode: "skipped_unavailable" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("allowed + POST 200 matching uid → ok verified", async () => {
    const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/auth/session/verified/outcome") {
        return new Response(JSON.stringify({ code: "OK" }), { status: 200 });
      }
      if ((init?.method ?? "GET") === "GET") {
        return new Response(
          JSON.stringify({ code: "OK", authenticated: true }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ code: "OK", uid: "uid-a" }), {
        status: 200,
      });
    });
    const getIdToken = vi.fn(async () => "id-token");
    const controller = createVerifiedAuthSessionSyncController({
      fetchImpl,
      getAvailability: () => ({ allowed: true }),
    });
    const result = await ensureVerifiedSessionBeforeProductNavigation(
      mockUser("uid-a", getIdToken),
      {
        getAvailability: () => ({ allowed: true }),
        getController: () => controller,
      },
    );
    expect(result).toEqual({ ok: true, mode: "verified" });
    expect(getIdToken).toHaveBeenCalled();
    const post = fetchImpl.mock.calls.find(
      (c) => c[0] === "/api/auth/session/verified" && c[1]?.method === "POST",
    );
    expect(post).toBeTruthy();
    expect(post![1]).toMatchObject({
      method: "POST",
      headers: expect.objectContaining({
        Authorization: "Bearer id-token",
      }),
    });
  });

  it("allowed + POST failure → ok false (do not navigate on legacy alone)", async () => {
    const fetchImpl = vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === "DELETE") {
        return new Response(JSON.stringify({ code: "OK" }), { status: 200 });
      }
      return new Response("nope", { status: 401 });
    });
    const controller = createVerifiedAuthSessionSyncController({
      fetchImpl,
      getAvailability: () => ({ allowed: true }),
    });
    const result = await ensureVerifiedSessionBeforeProductNavigation(
      mockUser("uid-a", async () => "tok"),
      {
        getAvailability: () => ({ allowed: true }),
        getController: () => controller,
      },
    );
    expect(result).toEqual({ ok: false, mode: "failed" });
    expect(controller.getState()).toBe("failed");
  });

  it("allowed + uid mismatch → ok false", async () => {
    const fetchImpl = vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === "DELETE") {
        return new Response(JSON.stringify({ code: "OK" }), { status: 200 });
      }
      return new Response(JSON.stringify({ code: "OK", uid: "other" }), {
        status: 200,
      });
    });
    const controller = createVerifiedAuthSessionSyncController({
      fetchImpl,
      getAvailability: () => ({ allowed: true }),
    });
    const result = await ensureVerifiedSessionBeforeProductNavigation(
      mockUser("uid-a", async () => "tok"),
      {
        getAvailability: () => ({ allowed: true }),
        getController: () => controller,
      },
    );
    expect(result).toEqual({ ok: false, mode: "failed" });
  });

  it("allowed + getIdToken throw → ok false", async () => {
    const fetchImpl = vi.fn();
    const controller = createVerifiedAuthSessionSyncController({
      fetchImpl,
      getAvailability: () => ({ allowed: true }),
    });
    const result = await ensureVerifiedSessionBeforeProductNavigation(
      mockUser("uid-a", async () => {
        throw new Error("token boom");
      }),
      {
        getAvailability: () => ({ allowed: true }),
        getController: () => controller,
      },
    );
    expect(result).toEqual({ ok: false, mode: "failed" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("null user when allowed → ok false", async () => {
    const result = await ensureVerifiedSessionBeforeProductNavigation(null, {
      getAvailability: () => ({ allowed: true }),
    });
    expect(result).toEqual({ ok: false, mode: "failed" });
  });

  it("user-facing failure message is stable", () => {
    expect(VERIFIED_SESSION_SYNC_FAILED_MESSAGE.length).toBeGreaterThan(10);
  });

  it("01-B4: concurrent token refresh during CTA sync still reaches verified", async () => {
    let releaseFirstToken!: (value: string) => void;
    const firstToken = new Promise<string>((r) => {
      releaseFirstToken = r;
    });
    let tokenCalls = 0;
    const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/auth/session/verified/outcome") {
        return new Response(JSON.stringify({ code: "OK" }), { status: 200 });
      }
      if ((init?.method ?? "GET") === "GET") {
        return new Response(
          JSON.stringify({ code: "OK", authenticated: true }),
          { status: 200 },
        );
      }
      if (init?.method === "DELETE") {
        return new Response(JSON.stringify({ code: "OK" }), { status: 200 });
      }
      return new Response(JSON.stringify({ code: "OK", uid: "uid-a" }), {
        status: 200,
      });
    });
    const controller = createVerifiedAuthSessionSyncController({
      fetchImpl,
      getAvailability: () => ({ allowed: true }),
    });
    const user = mockUser("uid-a", async () => {
      tokenCalls += 1;
      if (tokenCalls === 1) return firstToken;
      return "tok-refresh";
    });

    const gatePromise = ensureVerifiedSessionBeforeProductNavigation(user, {
      getAvailability: () => ({ allowed: true }),
      getController: () => controller,
    });
    // Simulate onIdTokenChanged while CTA sync is waiting on getIdToken.
    await Promise.resolve();
    const background = controller.handleAuthUser(
      mockUser("uid-a", async () => "tok-bg"),
    );
    releaseFirstToken("tok-cta");
    const [result] = await Promise.all([gatePromise, background]);

    expect(result).toEqual({ ok: true, mode: "verified" });
    expect(controller.getState()).toBe("verified");
  });
});
