import { describe, expect, it, vi } from "vitest";

import {
  createVerifiedSessionCorrelationId,
  emitVerifiedSessionEvidence,
  normalizeVerifiedSessionCorrelationId,
} from "@/lib/auth/verifiedSessionObservability";

describe("verifiedSessionObservability", () => {
  it("accepts safe correlation ids only", () => {
    expect(normalizeVerifiedSessionCorrelationId("abc12345")).toBe("abc12345");
    expect(normalizeVerifiedSessionCorrelationId("bad id")).toBeNull();
    expect(normalizeVerifiedSessionCorrelationId("short")).toBeNull();
    expect(normalizeVerifiedSessionCorrelationId(null)).toBeNull();
  });

  it("createVerifiedSessionCorrelationId is opaque and safe length", () => {
    const id = createVerifiedSessionCorrelationId(
      () => "123e4567-e89b-12d3-a456-426614174000",
    );
    expect(id).toBe("123e4567e89b12d3a456426614174000");
    expect(normalizeVerifiedSessionCorrelationId(id)).toBe(id);
  });

  it("emits structured evidence without inventing uidMatch=true", () => {
    const log = vi.fn();
    const event = emitVerifiedSessionEvidence(
      {
        source: "server",
        outcome: "created",
        verifiedClaim: true,
        reasonCode: "OK",
        correlationId: "corr12345678",
      },
      {
        log,
        env: { VERCEL_GIT_COMMIT_SHA: "abc123" },
        now: () => new Date("2026-11-29T00:00:00.000Z"),
      },
    );

    expect(event.uidMatch).toBeNull();
    expect(event.verifiedClaim).toBe(true);
    expect(event.deploymentSha).toBe("abc123");
    expect(log).toHaveBeenCalledWith(event);
    const raw = JSON.stringify(event);
    expect(raw).not.toMatch(/Bearer/i);
    expect(raw).not.toMatch(/@/);
  });

  it("records actual uidMatch boolean from caller", () => {
    const event = emitVerifiedSessionEvidence(
      {
        source: "client",
        outcome: "uid_mismatch",
        uidMatch: false,
        correlationId: "corr12345678",
      },
      { log: () => undefined },
    );
    expect(event.uidMatch).toBe(false);
    expect(event.outcome).toBe("uid_mismatch");
  });
});
