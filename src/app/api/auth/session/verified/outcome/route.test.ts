import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth/verifiedAuthSessionGate", () => ({
  isVerifiedAuthSessionEnabled: vi.fn(() => true),
}));

vi.mock("@/lib/auth/verifiedSession", () => ({
  getVerifiedViewerSession: vi.fn(async () => null),
}));

vi.mock("@/lib/auth/verifiedSessionObservability", async () => {
  const actual = await vi.importActual<
    typeof import("@/lib/auth/verifiedSessionObservability")
  >("@/lib/auth/verifiedSessionObservability");
  return {
    ...actual,
    emitVerifiedSessionEvidence: vi.fn(actual.emitVerifiedSessionEvidence),
  };
});

import { isVerifiedAuthSessionEnabled } from "@/lib/auth/verifiedAuthSessionGate";
import { getVerifiedViewerSession } from "@/lib/auth/verifiedSession";
import { emitVerifiedSessionEvidence } from "@/lib/auth/verifiedSessionObservability";
import { POST } from "@/app/api/auth/session/verified/outcome/route";

describe("POST /api/auth/session/verified/outcome", () => {
  beforeEach(() => {
    vi.mocked(isVerifiedAuthSessionEnabled).mockReturnValue(true);
    vi.mocked(getVerifiedViewerSession).mockResolvedValue(null);
    vi.mocked(emitVerifiedSessionEvidence).mockClear();
  });

  it("records client uidMatch from actual boolean (not invented)", async () => {
    const res = await POST(
      new Request("http://local/api/auth/session/verified/outcome", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          correlationId: "corr12345678",
          uidMatch: false,
          outcome: "uid_mismatch",
          uid: "should-be-ignored",
          email: "leak@example.com",
        }),
      }),
    );
    expect(res.status).toBe(200);
    expect(emitVerifiedSessionEvidence).toHaveBeenCalledWith(
      expect.objectContaining({
        source: "client",
        outcome: "uid_mismatch",
        uidMatch: false,
        correlationId: "corr12345678",
        reasonCode: "CLIENT_REPORTED",
      }),
    );
    const arg = vi.mocked(emitVerifiedSessionEvidence).mock.calls[0]![0];
    expect(JSON.stringify(arg)).not.toContain("leak@example.com");
    expect(JSON.stringify(arg)).not.toContain("should-be-ignored");
  });

  it("rejects invalid correlationId", async () => {
    const res = await POST(
      new Request("http://local/api/auth/session/verified/outcome", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          correlationId: "bad",
          uidMatch: true,
          outcome: "verified",
        }),
      }),
    );
    expect(res.status).toBe(400);
    expect(emitVerifiedSessionEvidence).not.toHaveBeenCalled();
  });

  it("rejects spoofed verified when no server session exists", async () => {
    vi.mocked(getVerifiedViewerSession).mockResolvedValue(null);
    const res = await POST(
      new Request("http://local/api/auth/session/verified/outcome", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          correlationId: "corr12345678",
          uidMatch: true,
          outcome: "verified",
        }),
      }),
    );
    expect(res.status).toBe(409);
    expect(emitVerifiedSessionEvidence).toHaveBeenCalledWith(
      expect.objectContaining({
        outcome: "failed",
        reasonCode: "CLIENT_OUTCOME_NO_SESSION",
      }),
    );
  });

  it("accepts verified only when server session present", async () => {
    vi.mocked(getVerifiedViewerSession).mockResolvedValue({
      uid: "uid-x",
      email: "x@ljd.invalid",
      emailVerified: true,
    } as never);
    const res = await POST(
      new Request("http://local/api/auth/session/verified/outcome", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          correlationId: "corr12345678",
          uidMatch: true,
          outcome: "verified",
        }),
      }),
    );
    expect(res.status).toBe(200);
    expect(emitVerifiedSessionEvidence).toHaveBeenCalledWith(
      expect.objectContaining({
        outcome: "verified",
        uidMatch: true,
        reasonCode: "CLIENT_REPORTED",
      }),
    );
  });
});
