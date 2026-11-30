# Decision Log

## 2026-11-26 — MISSION 01-A design

### Problem

verified-auth ON でも LoginClient が legacy `/api/auth/session` の直後に `/orders` 等へ遷移し、`FirebaseAuthProvider` の verified-session sync を待たない。preview では両フラグ YES のため、製品面に legacy cookie だけで入る競合が残る。

### Options considered

1. **Login 完了前に verified sync を await**（採用）  
   既存 `syncVerifiedAuthSession` を再利用。flag OFF は skip。変更が小さく、自動 binding を増やさない。
2. middleware で `/orders` に `lj_session` 必須化  
   guest UI と Mode A 互換を壊しやすい。今回は見送り。
3. login に identity-binding 自動配線  
   承認範囲外。不採用。

### Decision

`ensureVerifiedSessionBeforeProductNavigation` を追加し、password verified login・pending check 成功・登録完了 CTA・Google finalize・first-visit restore 遷移の前に呼ぶ。失敗時はエラー表示して製品面へ進まない。

### Constraints for later

- visit-awards は依然 email cookie 権威（server）。client gate で競合は縮小するが、identity 権威化は Mission 02/03 側。
- ChatGPT 完成判定は本ログでは先取りしない。

## 2026-11-26 — MISSION 01-A2

### AlreadyLoggedIn

- 問題: `<Link href="/orders">` が verified-session gate を迂回。
- 決定: 共通 `ensureVerifiedSessionBeforeProductNavigation` を使う button に変更。

### Session UID match

- 問題: HTTP 200 のみで verified 扱いになり、actor 不一致を検出できない。失敗時に旧 `lj_session` が残り得る。
- 決定: 応答 `uid === user.uid` を必須化。失敗時は DELETE して fail-closed。

### Deferred

- visit-awards email authority 本格移行 → Mission 02/03。
- SiteHeader の `/orders` はゲスト向けログハウス入口（認証必須画面ではない）。

## 2026-11-26 — MISSION 01-B commit gate

### visit-awards vs Preview P0 read ON

- Cookie-only + Mode B: `listViewerProfilesUnderAuthority` is identity-scoped when P0 read ON → no session ⇒ empty list ⇒ no awards.  
- Therefore Preview live (with documented env) does not rely solely on “R1 has no profile”.  
- Broader email-authority residue remains Mission 02/03; not a commit blocker for 01-B given Preview gates.

### Disk < 4 GiB

- No additional local vitest re-run; use 01-A2 evidence (127 passed / 11 skipped = local-DB skipIf).  
- Cloud build via Vercel Git push only.

## 2026-11-27 — MISSION 01-B LIVE

### Observed DB writes on R1 login

- AccountIdentity / Email / LegacyClaim: **delta 0**（BINDINGなし）。
- Profile +1 / AccountSettings +1 / FRN +1: R1 email-keyed、**identityId=null**。
- 判定: Mode B `identity_not_bound` の legacy email bootstrap（source契約内）。`verified_session_required` fail-closed とは別経路。
- C1/LAB: updatedAt / IDs / Donguri **不変**。
- Identity BOUND 完了とは扱わない。

### Runtime evidence

- Cursor側 Vercel logs 未取得 → ChatGPT connector 補完必須。
- RESULT: **EVIDENCE REVIEW REQUIRED**（UID一致の runtime 証明不足）。

## 2026-11-29 — MISSION 01-B2

### Root cause of resident-card write (01-B LIVE)

`GET /orders/resident-card` (RSC) called `ensureForestResidentForEmail` which, for Mode B `identity_not_bound`, performed legacy email AccountSettings/FRN create. Prefetch of that route could trigger the same path without intentional navigation.

### Decision: separate read vs provision (Mode B)

- GET/RSC/prefetch: `allowProvision=false` — return existing issued card only
- POST (actual mount): provision allowed — preserves I3.9 UNBOUND bootstrap contract without prefetch writes
- Mode A: GET provision unchanged
- Prefetch disabled on resident-card links as defense-in-depth (not sole safety)

### Decision: verified session evidence

- Server logs `verified_session_evidence` with outcome / reasonCode / correlationId
- Client reports `uidMatch` via `/outcome` after actual compare
- Never log raw UID/email/token; never invent uidMatch=true

### Decision: AS write trace context

- AsyncLocalStorage attribution for route/actorType/sourceHint on resident-card paths
- Full Production AS mystery remains MISSION 02

### Non-decisions (HOLD / deferred)

- No auto identity-binding
- No LegacyClaim auto-create
- No commit/push/deploy this mission
- 01-B LIVE HOLD not cleared

## 2026-11-29 — MISSION 01-B3

### Outcome endpoint hardening

- `verified` client report requires live `lj_session` (else 409 / CLIENT_OUTCOME_NO_SESSION)
- Consistency: verified⇔uidMatch true; uid_mismatch⇔false
- Diagnostic only — no auth/ownership mutation
- Client evidence labeled `CLIENT_REPORTED` (never alone = server auth proof)

### Session usability probe

- After POST+uidMatch, client GET `/api/auth/session/verified` must show `authenticated=true` before state=verified

### Profile bootstrap on /orders

- Deferred to Mission 02/03 (self-email Mode B identity_not_bound path; not cross-account CRITICAL here)
- Explicitly not claimed fixed by resident-card GET read-only alone

### Unrelated full-suite failures

- companionWriting copy expectation / daily-number compositeImages — outside auth mission; not treated as 01-B3 blockers after auth-critical green

## 2026-11-29 — MISSION 01-B3-FIX

### Server/client boundary

- DiaryBook client must not import server `diaryBookIncludePicker` (db/prisma)
- Shared DTO/helpers in `diaryBookIncludePickerShared.ts`
- AS writeTrace must not statically import ALS/`async_hooks`; register reader from `db.ts` bootstrap
- Forbidden: webpack polyfill / fallback hide / disable trace / disable typecheck

### Prior 2 failures attribution (reconfirmed)

- `companionWriting/types.copy.test.ts` + `daily-number/compositeImages.test.ts` still fail; diff does not touch those paths → **existing**, not this regression; remain deferred

### Deploy policy

- One commit + one Preview push; Production untouched; no redeploy loop; ChatGPT connector for READY if Cursor cannot see deploy

## 2026-11-29 — MISSION 01-B3-FIX2

### Comprehensive boundary (not one-path patching)

- After FIX, Period path still pulled `db`/`async_hooks` into client graph
- Extracted `diaryBookPeriodShared.ts`; all client-reachable DiaryBook period consumers use Shared
- Added transitive `"use client"` import-graph test (skips server actions)
- Do not use webpack polyfill / disable ALS / npm install `server-only` this mission
- Prior 2 suite failures remain deferred; paths untouched → not FIX2 regressions

## 2026-11-29 — MISSION 01-B3-FIX3

### Route Handler type contract

- Next 15 rejects optional Request on exported handlers (`Request | undefined`)
- Fix: required `Request`; update test fixtures — do not weaken handler types
- Validate with `next typegen` + tsc against `.next/types/validator.ts`
- Prior 2 full-suite failures: exist before this mission; 01-B2-or-earlier origin unproven → deferred

## 2026-11-30 — MISSION 01-B4

### Verified session product-entry race

- CTA must not treat a superseded sync generation as final failure
- Drain controller queue (`whenIdle`) + bounded retry before fail-closed
- Do not disable gate / skip UID match / skip session probe
- Client sync diagnostics are observational only (not auth authority)


