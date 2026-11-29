/**
 * MISSION 01-B3-FIX2 — Transitive client → server boundary scan.
 *
 * Walks every "use client" entry's value-import graph (type-only imports ignored).
 * Skips Next server-action modules ("use server" / app actions.ts) whose bodies
 * are not bundled into the browser graph.
 *
 * Forbidden sinks: @/lib/db, accountSettingsWriteContext, async_hooks, @prisma/client.
 */
import { existsSync, readFileSync, readdirSync, statSync } from "fs";
import path from "path";
import { describe, expect, it } from "vitest";

const SRC = path.resolve(__dirname, "../..");

const FORBIDDEN_FILES = new Set([
  path.join(SRC, "lib/db.ts"),
  path.join(SRC, "lib/observability/accountSettingsWriteContext.ts"),
]);
const FORBIDDEN_PKGS = new Set(["async_hooks", "@prisma/client"]);

const IMPORT_RE =
  /(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\sfrom\s+)?["']([^"']+)["']/g;

function stripComments(src: string): string {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");
}

function stripTypeOnlyImports(src: string): string {
  return src
    .replace(/^\s*import\s+type\s+.*?from\s+["'][^"']+["']\s*;?\s*$/gm, "")
    .replace(/^\s*export\s+type\s+\{[^}]*\}\s+from\s+["'][^"']+["']\s*;?\s*$/gm, "")
    .replace(
      /import\s+type\s*\{[\s\S]*?\}\s*from\s*["'][^"']+["']\s*;?/g,
      "",
    );
}

function walkFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = path.join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) walkFiles(p, out);
    else if (/\.(ts|tsx)$/.test(name) && !name.endsWith(".d.ts")) out.push(p);
  }
  return out;
}

function resolveSpec(spec: string, fromFile: string): string | null {
  if (spec.startsWith("@/")) {
    const rel = spec.slice(2);
    for (const e of [".ts", ".tsx", ".js", ".jsx"]) {
      const c = path.join(SRC, rel + e);
      if (existsSync(c)) return c;
    }
    for (const e of ["index.ts", "index.tsx"]) {
      const c = path.join(SRC, rel, e);
      if (existsSync(c)) return c;
    }
    return null;
  }
  if (spec.startsWith(".")) {
    const base = path.normalize(path.join(path.dirname(fromFile), spec));
    for (const e of [".ts", ".tsx", ".js", ".jsx"]) {
      if (existsSync(base + e)) return base + e;
    }
    for (const e of ["index.ts", "index.tsx"]) {
      const c = path.join(base, e);
      if (existsSync(c)) return c;
    }
    return null;
  }
  return `pkg:${spec}`;
}

function isServerActionModule(filePath: string): boolean {
  if (filePath.startsWith("pkg:")) return false;
  try {
    const head = readFileSync(filePath, "utf8").slice(0, 800);
    if (/["']use server["']/.test(head)) return true;
  } catch {
    return false;
  }
  return /\/actions\.tsx?$/.test(filePath);
}

function valueImports(filePath: string): Array<{ spec: string; resolved: string }> {
  if (filePath.startsWith("pkg:")) return [];
  let src: string;
  try {
    src = readFileSync(filePath, "utf8");
  } catch {
    return [];
  }
  const cleaned = stripTypeOnlyImports(stripComments(src));
  const out: Array<{ spec: string; resolved: string }> = [];
  IMPORT_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = IMPORT_RE.exec(cleaned))) {
    const resolved = resolveSpec(m[1]!, filePath);
    if (resolved) out.push({ spec: m[1]!, resolved });
  }
  return out;
}

/** True only for the Next client directive (not prose mentions in comments). */
function hasUseClientDirective(src: string): boolean {
  const head = src.slice(0, 800);
  // Strip block + line comments before looking for the directive.
  const cleaned = head
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "")
    .trimStart();
  return /^["']use client["']\s*;?/.test(cleaned);
}

function findClientEntries(): string[] {
  return walkFiles(SRC).filter((p) => {
    try {
      return hasUseClientDirective(readFileSync(p, "utf8"));
    } catch {
      return false;
    }
  });
}

function findForbiddenChains(): string[][] {
  const hits: string[][] = [];
  for (const start of findClientEntries()) {
    const parent = new Map<string, string | null>([[start, null]]);
    const q: string[] = [start];
    const seen = new Set<string>([start]);
    while (q.length) {
      const cur = q.shift()!;
      for (const { resolved: nxt } of valueImports(cur)) {
        if (nxt.startsWith("pkg:")) {
          const pkg = nxt.slice(4);
          if (FORBIDDEN_PKGS.has(pkg)) {
            const chain: string[] = [pkg];
            let n: string | null = cur;
            while (n) {
              chain.push(n);
              n = parent.get(n) ?? null;
            }
            chain.reverse();
            hits.push(chain);
          }
          continue;
        }
        if (isServerActionModule(nxt)) continue;
        if (seen.has(nxt)) continue;
        if (FORBIDDEN_FILES.has(nxt)) {
          const chain: string[] = [nxt];
          let n: string | null = cur;
          while (n) {
            chain.push(n);
            n = parent.get(n) ?? null;
          }
          chain.reverse();
          hits.push(chain);
          seen.add(nxt);
          continue;
        }
        seen.add(nxt);
        parent.set(nxt, cur);
        q.push(nxt);
      }
    }
  }
  const uniq: string[][] = [];
  const keys = new Set<string>();
  for (const c of hits) {
    const k = c.join(">");
    if (keys.has(k)) continue;
    keys.add(k);
    uniq.push(c);
  }
  return uniq;
}

function rel(p: string): string {
  if (p.startsWith("pkg:") || !p.startsWith(SRC)) return p;
  return path.relative(SRC, p);
}

describe("transitive server/client boundary (01-B3-FIX2)", () => {
  it("no use-client value-import graph reaches db / ALS / async_hooks / prisma runtime", () => {
    const chains = findForbiddenChains();
    const pretty = chains.map((c) => c.map(rel).join(" → "));
    expect(pretty, pretty.join("\n") || "(none)").toEqual([]);
  });

  it("diaryBookPeriodShared has no db/prisma/async_hooks imports", () => {
    const src = readFileSync(
      path.join(SRC, "lib/journal/diaryBookPeriodShared.ts"),
      "utf8",
    );
    const cleaned = stripTypeOnlyImports(stripComments(src));
    expect(cleaned).not.toMatch(/@\/lib\/db/);
    expect(cleaned).not.toMatch(/@prisma\/client/);
    expect(cleaned).not.toMatch(/async_hooks/);
  });

  it("client period panels import Shared, not server diaryBookPeriod", () => {
    for (const relPath of [
      "components/journal/DiaryBookEditPeriodPanel.tsx",
      "components/orders/DiaryBookCreateForm.tsx",
    ]) {
      const src = stripTypeOnlyImports(
        stripComments(readFileSync(path.join(SRC, relPath), "utf8")),
      );
      expect(src).toMatch(/diaryBookPeriodShared/);
      expect(src).not.toMatch(/diaryBookPeriod["']/);
    }
  });

  it("diaryBookPages (client-reachable) imports period Shared only", () => {
    const src = stripTypeOnlyImports(
      stripComments(
        readFileSync(path.join(SRC, "lib/journal/diaryBookPages.ts"), "utf8"),
      ),
    );
    expect(src).toMatch(/diaryBookPeriodShared/);
    expect(src).not.toMatch(/diaryBookPeriod["']/);
    expect(src).not.toMatch(/@\/lib\/db/);
  });
});
