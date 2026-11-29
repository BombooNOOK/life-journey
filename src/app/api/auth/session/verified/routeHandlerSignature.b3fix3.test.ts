/**
 * MISSION 01-B3-FIX3 — Next.js Route Handler signatures must not use optional Request.
 * Optional first args become `Request | undefined`, which fails Next 15 route validation.
 */
import { readFileSync, readdirSync, statSync } from "fs";
import path from "path";
import { describe, expect, it } from "vitest";

const APP = path.resolve(__dirname, "../../../..");

function walkRouteFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = path.join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) walkRouteFiles(p, out);
    else if (name === "route.ts" || name === "route.tsx") out.push(p);
  }
  return out;
}

describe("Route Handler signatures (01-B3-FIX3)", () => {
  it("no exported GET/POST/DELETE/etc uses optional Request first argument", () => {
    const bad: string[] = [];
    const re =
      /export\s+async\s+function\s+(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s*\(\s*[^)]*\?/g;
    for (const file of walkRouteFiles(APP)) {
      const src = readFileSync(file, "utf8");
      if (re.test(src)) {
        bad.push(path.relative(APP, file));
      }
      re.lastIndex = 0;
    }
    expect(bad).toEqual([]);
  });

  it("verified session handlers require Request", () => {
    const src = readFileSync(
      path.join(APP, "api/auth/session/verified/route.ts"),
      "utf8",
    );
    expect(src).toMatch(/export async function GET\(req: Request\)/);
    expect(src).toMatch(/export async function POST\(req: Request\)/);
    expect(src).toMatch(/export async function DELETE\(req: Request\)/);
    expect(src).not.toMatch(/export async function GET\(req\?:/);
    expect(src).not.toMatch(/export async function DELETE\(req\?:/);
  });
});
