import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  createVerifiedAuthSessionSyncController,
  resetVerifiedAuthSessionSyncControllerForTests,
  type VerifiedAuthSessionUser,
} from "@/lib/auth/syncVerifiedAuthSession";
import {
  getVerifiedAuthSessionClientSyncAvailability,
  isCapacitorLocalAssetsContext,
  isVerifiedAuthSessionClientEnabled,
} from "@/lib/auth/verifiedAuthSessionClientGate";

function mockUser(
  uid: string,
  getIdToken: () => Promise<string>,
): VerifiedAuthSessionUser {
  return { uid, getIdToken };
}

function okSessionResponse(uid: string) {
  return new Response(JSON.stringify({ code: "OK", uid }), { status: 200 });
}

function okAuthenticatedGet() {
  return new Response(
    JSON.stringify({ code: "OK", authenticated: true, uid: "ignored" }),
    { status: 200 },
  );
}

/** POST create + GET probe + outcome report. */
function fetchSessionHappyPath(uid: string) {
  return vi.fn(async (url: string, init?: RequestInit) => {
    if (url === "/api/auth/session/verified/outcome") {
      return new Response(JSON.stringify({ code: "OK" }), { status: 200 });
    }
    if (url === "/api/auth/session/verified" && (init?.method ?? "GET") === "GET") {
      return okAuthenticatedGet();
    }
    if (url === "/api/auth/session/verified" && init?.method === "POST") {
      return okSessionResponse(uid);
    }
    if (init?.method === "DELETE") {
      return new Response(JSON.stringify({ code: "OK" }), { status: 200 });
    }
    return okSessionResponse(uid);
  });
}

describe("verifiedAuthSessionClientGate", () => {
  it("defaults OFF", () => {
    expect(isVerifiedAuthSessionClientEnabled({})).toBe(false);
    expect(
      isVerifiedAuthSessionClientEnabled({
        NEXT_PUBLIC_LJD_VERIFIED_AUTH_SESSION_ENABLED: "YES",
      }),
    ).toBe(true);
  });

  it("local-assets (native + non-http) → unavailable", () => {
    expect(
      isCapacitorLocalAssetsContext({
        isNativePlatform: true,
        protocol: "capacitor:",
      }),
    ).toBe(true);
    expect(
      isCapacitorLocalAssetsContext({
        isNativePlatform: true,
        protocol: "https:",
      }),
    ).toBe(false);
    expect(
      getVerifiedAuthSessionClientSyncAvailability(
        { NEXT_PUBLIC_LJD_VERIFIED_AUTH_SESSION_ENABLED: "YES" },
        { isNativePlatform: true, protocol: "capacitor:" },
      ),
    ).toEqual({ allowed: false, reason: "unavailable" });
  });

  it("flag OFF → disabled even on browser", () => {
    expect(
      getVerifiedAuthSessionClientSyncAvailability(
        {},
        { isNativePlatform: false, protocol: "https:" },
      ),
    ).toEqual({ allowed: false, reason: "disabled" });
  });
});

describe("syncVerifiedAuthSession controller", () => {
  beforeEach(() => {
    resetVerifiedAuthSessionSyncControllerForTests();
  });

  it("flag OFF → verified POST 0", async () => {
    const fetchImpl = vi.fn();
    const controller = createVerifiedAuthSessionSyncController({
      fetchImpl,
      getAvailability: () => ({ allowed: false, reason: "disabled" }),
    });
    await controller.handleAuthUser(mockUser("u1", async () => "tok-1"));
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(controller.getState()).toBe("disabled");
  });

  it("local-assets → unavailable, no fetch", async () => {
    const fetchImpl = vi.fn();
    const controller = createVerifiedAuthSessionSyncController({
      fetchImpl,
      getAvailability: () => ({ allowed: false, reason: "unavailable" }),
    });
    await controller.handleAuthUser(mockUser("u1", async () => "tok"));
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(controller.getState()).toBe("unavailable");
  });

  it("authenticated + allowed → getIdToken → POST Bearer only, no body email/uid", async () => {
    const fetchImpl = fetchSessionHappyPath("uid-a");
    const getIdToken = vi.fn(async () => "exact-id-token");
    const controller = createVerifiedAuthSessionSyncController({
      fetchImpl,
      getAvailability: () => ({ allowed: true }),
      createCorrelationId: () => "corrtestid01",
    });

    await controller.handleAuthUser(mockUser("uid-a", getIdToken));

    expect(getIdToken).toHaveBeenCalledTimes(1);
    const postCall = fetchImpl.mock.calls.find(
      (c) => c[0] === "/api/auth/session/verified" && c[1]?.method === "POST",
    );
    expect(postCall).toBeTruthy();
    const init = postCall![1] as RequestInit;
    expect(init.credentials).toBe("same-origin");
    expect(init.headers).toMatchObject({
      Authorization: "Bearer exact-id-token",
      "x-ljd-correlation-id": "corrtestid01",
    });
    expect(init.body).toBeUndefined();
    const getCall = fetchImpl.mock.calls.find(
      (c) =>
        c[0] === "/api/auth/session/verified" &&
        (c[1]?.method ?? "GET") === "GET",
    );
    expect(getCall).toBeTruthy();
    const outcomeCall = fetchImpl.mock.calls.find(
      (c) => c[0] === "/api/auth/session/verified/outcome",
    );
    expect(outcomeCall).toBeTruthy();
    const outcomeBody = JSON.parse(String(outcomeCall![1]?.body));
    expect(outcomeBody).toEqual({
      correlationId: "corrtestid01",
      uidMatch: true,
      outcome: "verified",
    });
    expect(controller.getState()).toBe("verified");
  });

  it("POST failure → failed and DELETE clears prior session", async () => {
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
    await controller.handleAuthUser(mockUser("uid-a", async () => "tok"));
    expect(controller.getState()).toBe("failed");
    expect(fetchImpl.mock.calls.some((c) => c[1]?.method === "DELETE")).toBe(true);
  });

  it("response uid mismatch → failed (not verified)", async () => {
    const fetchImpl = vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === "DELETE") {
        return new Response(JSON.stringify({ code: "OK" }), { status: 200 });
      }
      if (_url === "/api/auth/session/verified/outcome") {
        return new Response(JSON.stringify({ code: "OK" }), { status: 200 });
      }
      return okSessionResponse("other-uid");
    });
    const controller = createVerifiedAuthSessionSyncController({
      fetchImpl,
      getAvailability: () => ({ allowed: true }),
      createCorrelationId: () => "corrtestid02",
    });
    await controller.handleAuthUser(mockUser("uid-a", async () => "tok"));
    expect(controller.getState()).toBe("failed");
    const outcomeCall = fetchImpl.mock.calls.find(
      (c) => c[0] === "/api/auth/session/verified/outcome",
    );
    expect(JSON.parse(String(outcomeCall![1]?.body))).toMatchObject({
      uidMatch: false,
      outcome: "uid_mismatch",
    });
  });

  it("HTTP 200 without uid → failed", async () => {
    const fetchImpl = vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === "DELETE") {
        return new Response(JSON.stringify({ code: "OK" }), { status: 200 });
      }
      return new Response(JSON.stringify({ code: "OK" }), { status: 200 });
    });
    const controller = createVerifiedAuthSessionSyncController({
      fetchImpl,
      getAvailability: () => ({ allowed: true }),
    });
    await controller.handleAuthUser(mockUser("uid-a", async () => "tok"));
    expect(controller.getState()).toBe("failed");
  });

  it("user null → DELETE verified session", async () => {
    const fetchImpl = vi.fn(
      async () => new Response(JSON.stringify({ code: "OK" }), { status: 200 }),
    );
    const controller = createVerifiedAuthSessionSyncController({
      fetchImpl,
      getAvailability: () => ({ allowed: true }),
      createCorrelationId: () => "corrtestid03",
    });
    await controller.handleAuthUser(null);
    const del = fetchImpl.mock.calls.find(
      (c) => c[0] === "/api/auth/session/verified" && c[1]?.method === "DELETE",
    );
    expect(del?.[1]).toMatchObject({
      method: "DELETE",
      credentials: "same-origin",
      headers: { "x-ljd-correlation-id": "corrtestid03" },
    });
    expect(controller.getState()).toBe("cleared");
  });

  it("DELETE failure → failed (not silent success)", async () => {
    const fetchImpl = vi.fn(async () => new Response("err", { status: 500 }));
    const controller = createVerifiedAuthSessionSyncController({
      fetchImpl,
      getAvailability: () => ({ allowed: true }),
    });
    await controller.handleAuthUser(null);
    expect(controller.getState()).toBe("failed");
  });

  it("repeated onIdTokenChanged → serializes; no parallel POST storm", async () => {
    let inFlight = 0;
    let maxInFlight = 0;
    const tokens = ["tok-a", "tok-a", "tok-a"];
    let tokenIdx = 0;
    const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((r) => setTimeout(r, 20));
      inFlight -= 1;
      if (url === "/api/auth/session/verified/outcome") {
        return new Response(JSON.stringify({ code: "OK" }), { status: 200 });
      }
      if ((init?.method ?? "GET") === "GET") return okAuthenticatedGet();
      return okSessionResponse("uid-a");
    });
    const controller = createVerifiedAuthSessionSyncController({
      fetchImpl,
      getAvailability: () => ({ allowed: true }),
    });

    const user = mockUser(
      "uid-a",
      async () => tokens[Math.min(tokenIdx++, tokens.length - 1)]!,
    );
    await Promise.all([
      controller.handleAuthUser(user),
      controller.handleAuthUser(user),
      controller.handleAuthUser(user),
    ]);

    expect(maxInFlight).toBe(1);
    const posts = fetchImpl.mock.calls.filter(
      (c) => c[0] === "/api/auth/session/verified" && c[1]?.method === "POST",
    );
    expect(posts.length).toBeGreaterThanOrEqual(1);
    expect(posts.length).toBeLessThanOrEqual(3);
    expect(controller.getState()).toBe("verified");
  });

  it("refreshed token → verified session re-issued with new Bearer", async () => {
    const fetchImpl = fetchSessionHappyPath("uid-a");
    const controller = createVerifiedAuthSessionSyncController({
      fetchImpl,
      getAvailability: () => ({ allowed: true }),
    });

    await controller.handleAuthUser(mockUser("uid-a", async () => "token-v1"));
    await controller.handleAuthUser(mockUser("uid-a", async () => "token-v2"));

    const posts = fetchImpl.mock.calls.filter(
      (c) => c[0] === "/api/auth/session/verified" && c[1]?.method === "POST",
    );
    expect(posts.length).toBe(2);
    expect(posts[0]![1]?.headers).toMatchObject({
      Authorization: "Bearer token-v1",
    });
    expect(posts[1]![1]?.headers).toMatchObject({
      Authorization: "Bearer token-v2",
    });
    expect(controller.getState()).toBe("verified");
  });

  it("stale previous user response is not treated as current success", async () => {
    let resolveOldToken!: (value: string) => void;
    const oldTokenGate = new Promise<string>((r) => {
      resolveOldToken = r;
    });

    const fetchImpl = vi.fn(async (_url: string, init?: RequestInit) => {
      if (_url === "/api/auth/session/verified/outcome") {
        return new Response(JSON.stringify({ code: "OK" }), { status: 200 });
      }
      if ((_url as string) === "/api/auth/session/verified" && (init?.method ?? "GET") === "GET") {
        return okAuthenticatedGet();
      }
      const auth = (init?.headers as Record<string, string>)?.Authorization;
      expect(auth).toBe("Bearer tok-new");
      return okSessionResponse("uid-new");
    });

    const controller = createVerifiedAuthSessionSyncController({
      fetchImpl,
      getAvailability: () => ({ allowed: true }),
    });

    const p1 = controller.handleAuthUser(mockUser("uid-old", () => oldTokenGate));
    const p2 = controller.handleAuthUser(mockUser("uid-new", async () => "tok-new"));
    resolveOldToken("tok-old");
    await Promise.all([p1, p2]);

    const posts = fetchImpl.mock.calls.filter(
      (c) => c[0] === "/api/auth/session/verified" && c[1]?.method === "POST",
    );
    expect(posts).toHaveLength(1);
    expect(posts[0]![1]?.headers).toMatchObject({
      Authorization: "Bearer tok-new",
    });
    expect(controller.getState()).toBe("verified");
  });

  it("rapid same-user events coalesce via generation skip when possible", async () => {
    const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
      await new Promise((r) => setTimeout(r, 10));
      if (url === "/api/auth/session/verified/outcome") {
        return new Response(JSON.stringify({ code: "OK" }), { status: 200 });
      }
      if ((init?.method ?? "GET") === "GET") return okAuthenticatedGet();
      return okSessionResponse("uid-a");
    });
    const controller = createVerifiedAuthSessionSyncController({
      fetchImpl,
      getAvailability: () => ({ allowed: true }),
    });

    let n = 0;
    const user = mockUser("uid-a", async () => `tok-${++n}`);
    await Promise.all([
      controller.handleAuthUser(user),
      controller.handleAuthUser(user),
      controller.handleAuthUser(user),
    ]);

    expect(fetchImpl.mock.calls.length).toBeGreaterThanOrEqual(1);
    expect(fetchImpl.mock.calls.length).toBeLessThanOrEqual(3);
    expect(controller.getState()).toBe("verified");
  });

  it("getIdToken failure → failed; does not invent identity", async () => {
    const fetchImpl = vi.fn();
    const controller = createVerifiedAuthSessionSyncController({
      fetchImpl,
      getAvailability: () => ({ allowed: true }),
    });
    await controller.handleAuthUser(
      mockUser("uid-a", async () => {
        throw new Error("no_token");
      }),
    );
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(controller.getState()).toBe("failed");
    expect(controller.getLastFailure()?.stage).toBe("TOKEN_ACQUISITION");
  });

  it("01-B4: GET probe uses cache no-store and retries once before fail-closed", async () => {
    let getCount = 0;
    const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/auth/session/verified/outcome") {
        return new Response(JSON.stringify({ code: "OK" }), { status: 200 });
      }
      if ((init?.method ?? "GET") === "GET") {
        getCount += 1;
        expect(init?.cache).toBe("no-store");
        if (getCount === 1) {
          return new Response(
            JSON.stringify({ code: "OK", authenticated: false }),
            { status: 200 },
          );
        }
        return okAuthenticatedGet();
      }
      if (init?.method === "DELETE") {
        return new Response(JSON.stringify({ code: "OK" }), { status: 200 });
      }
      return okSessionResponse("uid-a");
    });
    const controller = createVerifiedAuthSessionSyncController({
      fetchImpl,
      getAvailability: () => ({ allowed: true }),
    });
    await controller.handleAuthUser(mockUser("uid-a", async () => "tok"));
    expect(getCount).toBe(2);
    expect(controller.getState()).toBe("verified");
  });

  it("01-B4: persistent probe failure records SESSION_PROBE and clears cookie", async () => {
    const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/auth/session/verified/outcome") {
        return new Response(JSON.stringify({ code: "OK" }), { status: 200 });
      }
      if ((init?.method ?? "GET") === "GET") {
        return new Response(
          JSON.stringify({ code: "OK", authenticated: false }),
          { status: 200 },
        );
      }
      if (init?.method === "DELETE") {
        return new Response(JSON.stringify({ code: "OK" }), { status: 200 });
      }
      return okSessionResponse("uid-a");
    });
    const controller = createVerifiedAuthSessionSyncController({
      fetchImpl,
      getAvailability: () => ({ allowed: true }),
    });
    await controller.handleAuthUser(mockUser("uid-a", async () => "tok"));
    expect(controller.getState()).toBe("failed");
    expect(controller.getLastFailure()?.stage).toBe("SESSION_PROBE");
    const deletes = fetchImpl.mock.calls.filter((c) => c[1]?.method === "DELETE");
    expect(deletes.length).toBeGreaterThanOrEqual(1);
  });

  it("01-B4: ensureVerifiedForProductEntry waits for newer generation", async () => {
    let releaseSlow!: (value: string) => void;
    const slowToken = new Promise<string>((r) => {
      releaseSlow = r;
    });
    const fetchImpl = fetchSessionHappyPath("uid-a");
    const controller = createVerifiedAuthSessionSyncController({
      fetchImpl,
      getAvailability: () => ({ allowed: true }),
    });

    const ensurePromise = controller.ensureVerifiedForProductEntry(
      mockUser("uid-a", async () => slowToken),
    );
    await Promise.resolve();
    const bg = controller.handleAuthUser(
      mockUser("uid-a", async () => "tok-fast"),
    );
    releaseSlow("tok-slow");
    const [ok] = await Promise.all([ensurePromise, bg]);
    expect(ok).toBe(true);
    expect(controller.getState()).toBe("verified");
  });
});
