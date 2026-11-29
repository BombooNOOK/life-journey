/**
 * MISSION 01-B2 — GET/prefetch must not provision AccountSettings/FRN (Mode B).
 */

import { beforeEach, describe, expect, it, vi } from "vitest";

import { ensureForestResidentForEmail } from "@/lib/forestResident/forestResidentNumber";

describe("ensureForestResidentForEmail allowProvision (01-B2)", () => {
  const allocate = vi.fn(async () => "BN-000802999");
  const accountSettings = {
    findUnique: vi.fn(),
    findFirst: vi.fn(),
    findUniqueOrThrow: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
  };
  const profile = { findFirst: vi.fn() };
  const db = { accountSettings, profile } as never;

  beforeEach(() => {
    allocate.mockClear();
    for (const fn of Object.values(accountSettings)) fn.mockReset();
    profile.findFirst.mockReset();
    profile.findFirst.mockResolvedValue(null);
  });

  it("Mode B UNBOUND + allowProvision=false → no create (read existing miss → null)", async () => {
    accountSettings.findUnique.mockResolvedValueOnce(null);
    const resolveOwnership = vi.fn(async () => ({
      state: "UNBOUND" as const,
      identityId: null,
      firebaseUid: "uid-r1",
      evidenceSource: "VERIFIED_FIREBASE_UID" as const,
      legacyActorKeys: [] as string[],
      verifiedEmailMetadata: "",
      reason: "identity_not_bound",
    }));

    const card = await ensureForestResidentForEmail("r1@ljd.invalid", {
      db,
      allocateResidentNumber: allocate,
      resolveOwnership,
      isVerifiedAuthEnabled: () => true,
      allowProvision: false,
    });

    expect(card).toBeNull();
    expect(accountSettings.create).not.toHaveBeenCalled();
    expect(accountSettings.update).not.toHaveBeenCalled();
    expect(allocate).not.toHaveBeenCalled();
  });

  it("Mode B UNBOUND + allowProvision=false → returns existing issued card", async () => {
    const issuedAt = new Date("2026-11-27T14:23:55Z");
    accountSettings.findUnique.mockResolvedValueOnce({
      id: "settings-r1",
      email: "r1@ljd.invalid",
      identityId: null,
      forestResidentNumber: "BN-000802100",
      forestResidentIssuedAt: issuedAt,
      forestResidentDisplayName: null,
      createdAt: issuedAt,
    });
    profile.findFirst.mockResolvedValueOnce(null);
    const resolveOwnership = vi.fn(async () => ({
      state: "UNBOUND" as const,
      identityId: null,
      firebaseUid: "uid-r1",
      evidenceSource: "VERIFIED_FIREBASE_UID" as const,
      legacyActorKeys: [] as string[],
      verifiedEmailMetadata: "",
      reason: "identity_not_bound",
    }));

    const card = await ensureForestResidentForEmail("r1@ljd.invalid", {
      db,
      allocateResidentNumber: allocate,
      resolveOwnership,
      isVerifiedAuthEnabled: () => true,
      allowProvision: false,
    });

    expect(card?.residentNumber).toBe("BN-000802100");
    expect(accountSettings.create).not.toHaveBeenCalled();
  });

  it("Mode B UNBOUND + allowProvision=true → legacy bootstrap create still allowed", async () => {
    const issuedAt = new Date("2026-11-27T14:23:55Z");
    accountSettings.findUnique.mockResolvedValueOnce(null);
    accountSettings.create.mockResolvedValueOnce({
      id: "settings-new",
      email: "r1@ljd.invalid",
      identityId: null,
      forestResidentNumber: "BN-000802999",
      forestResidentIssuedAt: issuedAt,
      forestResidentDisplayName: null,
      createdAt: issuedAt,
    });
    profile.findFirst.mockResolvedValueOnce(null);
    const resolveOwnership = vi.fn(async () => ({
      state: "UNBOUND" as const,
      identityId: null,
      firebaseUid: "uid-r1",
      evidenceSource: "VERIFIED_FIREBASE_UID" as const,
      legacyActorKeys: [] as string[],
      verifiedEmailMetadata: "",
      reason: "identity_not_bound",
    }));

    const card = await ensureForestResidentForEmail("r1@ljd.invalid", {
      db,
      allocateResidentNumber: allocate,
      resolveOwnership,
      isVerifiedAuthEnabled: () => true,
      allowProvision: true,
    });

    expect(card?.residentNumber).toBe("BN-000802999");
    expect(accountSettings.create).toHaveBeenCalledTimes(1);
    expect(accountSettings.create.mock.calls[0]![0].data.identityId).toBeUndefined();
  });

  it("Mode B AMBIGUOUS + allowProvision=true → still null (no create)", async () => {
    const resolveOwnership = vi.fn(async () => ({
      state: "AMBIGUOUS" as const,
      identityId: null,
      firebaseUid: "uid-x",
      evidenceSource: "VERIFIED_FIREBASE_UID" as const,
      legacyActorKeys: [] as string[],
      verifiedEmailMetadata: "",
      reason: "multiple_identities",
    }));

    const card = await ensureForestResidentForEmail("x@ljd.invalid", {
      db,
      allocateResidentNumber: allocate,
      resolveOwnership,
      isVerifiedAuthEnabled: () => true,
      allowProvision: true,
    });

    expect(card).toBeNull();
    expect(accountSettings.create).not.toHaveBeenCalled();
  });
});
