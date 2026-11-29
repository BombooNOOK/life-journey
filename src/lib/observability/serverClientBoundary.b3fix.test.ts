/**
 * MISSION 01-B3-FIX — Prevent Node-only modules from entering client graphs.
 */
import { readFileSync } from "fs";
import path from "path";
import { describe, expect, it } from "vitest";

const root = path.resolve(__dirname, "../../..");

function readSrc(rel: string): string {
  return readFileSync(path.join(root, "src", rel), "utf8");
}

/** Strip block + line comments so boundary assertions ignore documentation mentions. */
function stripComments(src: string): string {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");
}

/** Collect import/export-from module specifiers (handles multiline import blocks). */
function moduleSpecifiers(src: string): string[] {
  const cleaned = stripComments(src);
  const specs: string[] = [];
  const re = /\b(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\sfrom\s+)?["']([^"']+)["']/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(cleaned))) {
    specs.push(m[1]!);
  }
  return specs;
}

describe("server/client boundary (01-B3-FIX)", () => {
  it("accountSettingsWriteTrace does not statically import async_hooks or ALS context", () => {
    const src = readSrc("lib/observability/accountSettingsWriteTrace.ts");
    const specs = moduleSpecifiers(src);
    expect(specs).not.toContain("async_hooks");
    expect(specs.some((s) => s.includes("accountSettingsWriteContext"))).toBe(
      false,
    );
    expect(src).toMatch(/registerAccountSettingsWriteTraceContextReader/);
  });

  it("diaryBookIncludePickerShared has no prisma/db/async_hooks imports", () => {
    const src = readSrc("lib/journal/diaryBookIncludePickerShared.ts");
    const specs = moduleSpecifiers(src);
    expect(specs).not.toContain("@/lib/db");
    expect(specs).not.toContain("@prisma/client");
    expect(specs).not.toContain("async_hooks");
    expect(specs.some((s) => s.includes("accountSettingsWrite"))).toBe(false);
  });

  it("client DiaryBook month list imports shared helpers, not server picker", () => {
    const specs = moduleSpecifiers(
      readSrc("components/journal/DiaryBookIncludeInBookMonthList.tsx"),
    );
    expect(specs).toContain("@/lib/journal/diaryBookIncludePickerShared");
    expect(specs).not.toContain("@/lib/journal/diaryBookIncludePicker");
  });

  it("client DiaryBookCreateForm imports shared DTO/period helpers only", () => {
    const specs = moduleSpecifiers(
      readSrc("components/orders/DiaryBookCreateForm.tsx"),
    );
    expect(specs).toContain("@/lib/journal/diaryBookIncludePickerShared");
    expect(specs).not.toContain("@/lib/journal/diaryBookIncludePicker");
    expect(specs).toContain("@/lib/journal/diaryBookPeriodShared");
    expect(specs).not.toContain("@/lib/journal/diaryBookPeriod");
  });
});
