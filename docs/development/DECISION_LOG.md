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
