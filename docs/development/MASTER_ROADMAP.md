# LJD Master Roadmap

Status: Working notes（ChatGPT 完成判定の先取りはしない）

Priority goal: 2027-01-01 までに、本人が安心して人生のあしあとを綴り始められる状態。

## Mission list

| ID | Title | Status |
|---|---|---|
| 01-0 | R1 事前安全確認 | PASS A（2026-11-26） |
| 01-A | 認証完了処理の安全性確立 | CONDITIONAL ACCEPTANCE → 01-A2 へ |
| 01-A2 | 認証安全性の最終仕上げ | ChatGPT REVIEW PASS A |
| **01-B** | Preview 反映・検証準備 | deploy PASS A（ChatGPT） |
| **01-B LIVE** | R1 verified session 実検証 | **HOLD**（証拠不足；解除しない） |
| **01-B2** | session証明 + resident-card副作用 | CONDITIONAL PASS A |
| **01-B3** | 最終検証・Preview反映 | pushed; Preview build ERROR → **01-B3-FIX** |
| **01-B3-FIX** | Preview Build Recovery（async_hooks boundary） | HOLD（Period 経路残存）→ **01-B3-FIX2** |
| **01-B3-FIX2** | Server/Client boundary comprehensive fix | HOLD（route type）→ **01-B3-FIX3** |
| **01-B3-FIX3** | Next.js Route Handler type recovery | PASS A (Preview build) |
| **01-B LIVE RETEST** | R1 product entry | FAIL gate / HOLD → **01-B4** |
| **01-B4** | Verified session root cause & recovery | push pending → DEPLOYMENT VERIFICATION |
| 01-C | R1 残存認証経路・最終 CLOSE | not started |
| 02 | AccountSettings 不明更新問題 | blocked / later |
| 03 | Production P0 Identity 基盤安定化 | blocked / later |
| 04 | P1・Value・Commerce・Diary 移行 | later |
| 05 | あしあと保全（保存・export・復元） | later |
| 06 | Web / Native ハイブリッド化 | later |
| 07 | 森のお引越し・長期保全 | later |

## Dependencies

- 01-A → 01-B → 01-C の順。01-A 成功でも Production gate は自動解除しない。
- 02 は Production AccountSettings 問題。01 とは分離。
- GATE_X6 OPEN / CANARY false / P0 read rollout BLOCKED を維持。
