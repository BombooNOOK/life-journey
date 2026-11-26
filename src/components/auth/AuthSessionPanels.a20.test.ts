import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * A20 — AlreadyLoggedIn must not bypass verified-session gate via raw Link.
 */
describe("AlreadyLoggedInPanel navigation gate (01-A2)", () => {
  it("uses ensureVerifiedSessionBeforeProductNavigation instead of bare /orders Link", () => {
    const src = readFileSync(
      join(process.cwd(), "src/components/auth/AuthSessionPanels.tsx"),
      "utf8",
    );
    const blockStart = src.indexOf("export function AlreadyLoggedInPanel");
    expect(blockStart).toBeGreaterThanOrEqual(0);
    const nextExport = src.indexOf("\nexport function", blockStart + 1);
    const block = src.slice(blockStart, nextExport === -1 ? undefined : nextExport);

    expect(block).toContain("ensureVerifiedSessionBeforeProductNavigation");
    expect(block).toContain("VERIFIED_SESSION_SYNC_FAILED_MESSAGE");
    expect(block).not.toMatch(/<Link[^>]*href=["']\/orders["']/);
    expect(block).toContain('router.push("/orders")');
  });
});
