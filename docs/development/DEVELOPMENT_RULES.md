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

## Disk (01-B provisional)

- ≥4 GiB: local light tests OK  
- <4 GiB: prefer read-only; HOLD if new impl/tests required  
- ≤2 GiB: stop development work  
- Local full production build forbidden; use Vercel cloud build on approved push  
- No autonomous cleanup
