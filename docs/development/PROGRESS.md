# Progress

## MISSION 01-B3-FIX2 (2026-11-29)

### Root cause (remaining after FIX)

`DiaryBookEditPeriodPanel` / `DiaryBookCreateForm` / `diaryBookPages` imported `@/lib/journal/diaryBookPeriod`, which top-level-imported `@/lib/db` → ALS → `async_hooks`. Preview `dpl_6eqm26…` @ `b3361624` failed.

### Comprehensive graph review

- Scanned **all** `"use client"` entries (value imports; type-only ignored)
- Excluded Next server-action modules (`"use server"` / `actions.ts`) from client bundle edges
- Pre-fix: **8** client→db chains, **all** via `diaryBookPeriod.ts`
- Admin→actions→db paths treated as server-action RPC (not browser webpack bodies)
- Post-fix: **0** forbidden chains

### Fix

- `diaryBookPeriodShared.ts` — constants + pure date/range utils
- `diaryBookPeriod.ts` — Prisma `countJournalEntriesInDiaryBookPeriod` + re-exports
- Clients + `diaryBookPages` / `diaryBookForm` / include-picker period utils → Shared
- Transitive boundary test: `serverClientBoundary.b3fix2.test.ts`
- `db.ts` comment marks server-only (no `server-only` package — not installed; npm install forbidden)

### Verification

- **14 files / 76 tests PASS** (FIX+FIX2 boundary, ALS, writeTrace, DiaryBook period/picker, auth, resident)
- Prior 2 full-suite failure paths **untouched** this diff
- tsc: **no new production-source errors** in touched modules
- Local full build: not run; final = Vercel Git Preview

### Disk

~9.47 GiB free throughout (above 4 GiB floor)

---

## MISSION 01-B3-FIX (2026-11-29)

### Root cause

Client `DiaryBookIncludeInBookMonthList` / `DiaryBookCreateForm` imported `@/lib/journal/diaryBookIncludePicker`, which imported `@/lib/db`, which pulled `accountSettingsWriteTrace` → static `accountSettingsWriteContext` → Node `async_hooks`. Webpack client compile failed on Preview (`dpl_6STcEs7…`).

### Fix

- Extract client-safe helpers/DTO to `diaryBookIncludePickerShared.ts`; server picker keeps Prisma loaders + re-exports
- Client components import Shared only
- Move ALS types to `accountSettingsWriteTraceTypes.ts`
- `accountSettingsWriteTrace` registers context reader at runtime (wired from `db.ts`); no static import of context/`async_hooks`
- Boundary regression tests in `serverClientBoundary.b3fix.test.ts`

### Verification (local)

- Required suites: **12 files / 67 tests PASS** (boundary, ALS context, writeTrace, DiaryBook, sync/evidence/outcome, resident B2/I39)
- Prior 2 full-suite failures reconfirmed **unchanged** (companionWriting copy; daily-number composite) — **0 lines** of this diff touch those trees; existing expectation/pixel issues → deferred
- tsc: **no new production-source errors**; ProcessEnv test-fixture strictness pre-existed at `2b56ca28` (stash baseline)
- Local full build: **not run** (forbidden); final build = Vercel Git Preview

### Disk

Start ~10.38 → mid ~9.55 GiB (above 4 GiB floor)

### Firebase SA

Downloads/home SA json for preview: **not found** this session; `~/.ljd-preview-pm1-url` present. No key mutation.

---

## MISSION 01-B3 (2026-11-29)

### Final safety review

**A. Session evidence**  
- Server: token verify / create / clear / GET authenticated (distinct events)  
- Client: uidMatch from actual compare via `/outcome` (`CLIENT_REPORTED`)  
- Spoofed `verified` without lj_session → 409 + `CLIENT_OUTCOME_NO_SESSION`  
- Sync requires follow-up GET `authenticated=true` before client "verified"  
- correlationId ≠ credential

**B. Resident-card**  
- Mode B GET/RSC: allowProvision=false  
- Mount POST = actual navigation (not separate register click); idempotent FRN/welcome_gift  
- Prefetch disabled + server read-only

**C. Other Profile bootstrap**  
- `/orders` etc. still may email-bootstrap Profile on Mode B `identity_not_bound`  
- Self-email only; not cross-account CRITICAL for this Preview stack → Mission 02/03  
- Not claimed fixed by resident-card change alone

**D. AS trace ALS**  
- Parallel contexts isolated (test)  
- Trace failures do not weaken writes  
- Production AS mystery remains open (02)

**E. Regression**  
- Auth-critical suites: **85 passed**  
- Full vitest: **1549 passed / 4 failed / 150 skipped** then auth 2 fixed → remaining unrelated 2 failures (companionWriting copy; daily-number compositeImages) outside auth scope  
- Skips = local-DB `skipIf(!runLocal)` integration  
- Lint: warnings only (pre-existing unused vars)  
- tsc: pre-existing ProcessEnv strictness in some tests; no auth source blockers

### Preview DB baseline (read-only, 2026-11-29)

Matches 01-B LIVE POST: AI=1 / AIE=2 / LC=0 / Profile=2 / AS=2 / FRN=2 / Donguri=4 SUM=53 / Order=0 / Journal=0  
R1 UNBOUND (identityId null); C1 BOUND unchanged.

### Disk

Start 11.40 → min ~10.84 → end see FINAL REPORT
