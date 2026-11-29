# LJD Autonomous Development Rules

## Roles

- ChatGPT: 全体設計・完成条件・安全基準・完成判定
- Cursor: 技術調査・設計・実装・修正・テスト・原因分析（AUTHORIZED SCOPE 内）
- User: 重要判断・権限承認・実機確認

## Safety gates (do not auto-clear)

- GATE_X6 = OPEN
- CANARY_ACTIVE = false
- Production P0 read rollout = BLOCKED
- general / Production email change = NOT AUTHORIZED
- Binding POST / transition POST = NOT AUTHORIZED

## Stop before

日記の保存・削除・引っ越し、みんなのアプリへの反映、ログイン（live）、支払い、誰が読めるかの変更 — 日常の言葉で説明し承認を待つ（`.cursor/rules/diary-app-caution.mdc`）。

## Default forbid

Production mutation、Preview/Production deploy、commit/push（明示承認まで）、env mutation、live Firebase/DB write、自動 identity-binding 導入、破壊的 git/cleanup。

## Disk safety (MANDATORY — MISSION 01-B2)

Confirm free space:

- before work starts
- before/after implementation bursts
- before/after each test run
- periodically during long sessions

Thresholds (no exceptions for “read-only-ish” missions):

| Free space | Action |
|---|---|
| ≥4 GiB | Light implementation + local/mock tests OK |
| <4 GiB | Stop new implementation and test execution |
| ≤2 GiB | Stop all development work |

Additional:

- Local full production build forbidden; use Vercel cloud build on approved push
- No `npm install` / dependency upgrades / package downloads unless explicitly authorized
- No autonomous cleanup / file deletion to “create” free space
- If free space drops sharply, report candidate causes and STOP

## Observability hygiene

- Never log raw email / UID / token / cookie / session secret
- Prefer structured events with booleans, reason codes, opaque correlation ids
- Do not invent `uidMatch=true`; record actual compare results only
