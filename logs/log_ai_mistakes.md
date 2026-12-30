# AI エージェントのミス記録

## 目的

AI エージェント（親・サブエージェント・レビュアー）が作業中に犯したミスを記録する。ある程度溜まった時点で内容を分析し、ミスが起きないように skill / command / hook を改善するための一次データとして使う。

## 運用ルール

- 配置先はリポジトリルート直下の `logs/log_ai_mistakes.md` とする（`docs/` 配下には置かない）。
- 末尾に追記するだけにする。既存エントリは編集も削除もしない。例外は、改善後の `status` の更新と、スクリプトによる `issue_pr` への番号の補完だけである。
- エントリは、発生した PR とは別の後続 PR に自動で合流することがある。発生元の作業は、差分の PR ではなく各エントリの `issue_pr:` で識別する。
- ファイルを増やさない。このファイル 1 つに追記し続ける。
- 観測した事実だけを書く。憶測は書かない。原因が分からない場合は `root_cause: 不明` とする。
- 個人情報、秘密情報、ユーザー固有の絶対パス・ホームディレクトリ名は書かない。
- 書き込むのは AI だけで、人間は読むだけにする。AI は `/work` の実行中に、常設規則に従って自動で追記する。追記の契約の正本は `commands/work.md` の「ミス・停止ログへの自動追記（共有契約）」。
- 追記は `pending-log.sh` で行い、このファイルへ直接は書かない。雛形の「（まだありません…）」行は、最初の追記時にスクリプトが削除する。

## 記録対象

- 記録する: AI のミス。ユーザーやレビュアー、CI、hook の指摘で発覚したものを含む。
- 記録しない: 設計どおりの承認待ち、正常な完了、ユーザーの方針変更。
- ワークフローが完了せず停止した事例は `logs/log_workflow_stops.md` に記録する。

## エントリ形式

1 エントリは 1 つの `###` 見出しとし、下のキーを固定の順序で書く。見出しは `YYYY-MM-DD-NN <一行要約>`（NN は保存時にスクリプトが付ける9桁の番号。以前のエントリでは同日内の連番）。

```text
### YYYY-MM-DD-NN <一行要約>
date:
agent:            # 親 / サブエージェント名 / レビュアー
workflow:         # work / task / task-manager / docs-sync / git-pr / review-merge など
step:             # command 仕様上の位置。例: task Phase 1 Step 2
issue_pr:         # 発生元。#123 / PR #124 | PR #124 | #123（PR 作成前） | none（issue もない）
category:         # 下記の語彙から 1 つ
detected_by:      # self | user | reviewer | ci | hook
what_happened:    # 事実のみ
root_cause:       # 仕様の曖昧さ | 仕様の欠落 | 仕様に従わなかった | 文脈不足 | ツール制約 | 不明
impact:           # 手戻り規模。例: 再作業、誤 commit、報告漏れ
preventable_by:   # skill_change | hook | doc | none | unknown
improvement:      # 具体的な改善案。対象ファイルと変更内容
status:           # open | addressed(#issue) | wontfix
```

### category の語彙

- `plan_deviation`: 承認済みプランからの逸脱
- `scope_creep`: 範囲を超えた変更
- `wrong_branch_or_git_state`: 誤ったブランチや git 状態での操作
- `ownership_violation`: 委譲境界の越境（親が行うべきことを他が行った、またはその逆）
- `misreport`: 誤報告・報告漏れ
- `wrong_assumption`: 確認せずに置いた誤った前提
- `language_policy`: 言語指示（日本語対応など）の違反
- `tool_misuse`: ツールの誤用
- `other`: 上記以外

## エントリ

### 2026-12-30-171758661 調査用スクリプトをセッション一時領域外に作成しようとした
date: 2026-12-30
agent: claude
workflow: task
step: task Phase 1 Step 1
issue_pr: #226 / PR #232
category: tool_misuse
detected_by: hook
what_happened: カメラの計算用スクリプトを /tmp 直下へ作成しようとして PreToolUse hook に拒否された。ファイルは作成されなかった。
root_cause: 仕様に従わなかった
impact: ファイルを作らず node -e で再計算し、調査を継続した。
preventable_by: skill_change
improvement: commands/task.md の調査手順に一時ファイル不要の計算例を加える。
status: open

### 2026-12-30-183626290 マージ後の親 issue 処理に作業ブランチ検査を誤用
date: 2026-12-30
agent: 親
workflow: review-merge
step: review-merge Step 3 close-issue
issue_pr: #226 / PR #232
category: tool_misuse
detected_by: self
what_happened: マージ後に作業ブランチが削除された状態で親 issue の close 前に不要な配送先検証を追加し、working_branch で停止した。
root_cause: 仕様に従わなかった
impact: ブランチ検査の対象を確認し、close-issue の所定の手順で対象を指定して完了した。
preventable_by: doc
improvement: commands/review-merge.md の Step 3 にブランチ削除後の親 issue 処理とブランチへの送信との区別を明記する。
status: open

### 2026-12-31-065103865 issue 本文に、選択点のラベル名を古いコメントのまま誤って書いた
date: 2026-12-31
agent: 親
workflow: new-issue
step: new-issue Step 4
issue_pr: #235 / PR #236
category: wrong_assumption
detected_by: self
what_happened: issue #235 の本文に、選択点のラベルを I, J, K と書いた。実際に表示される名前は P, Q, R だった。SelectionManager.ts の古いコメントを根拠にし、getLabel の実装を確認していなかった。プラン作成時の worker の調査結果と照合して気付いた。
root_cause: 仕様に従わなかった
impact: プランと PR 本文での訂正。実装への影響なし
preventable_by: none
improvement: 画面に表示される値を issue に書くときは、コメントではなく値を作るコードか画面で確認する
status: open

### 2026-12-31-071012052 追加したブラウザテストがカメラの静止を停止と誤判定し、CI が失敗した
date: 2026-12-31
agent: サブエージェント（agy、実装 worker）
workflow: task
step: task Phase 1 Step 3
issue_pr: #235 / PR #236
category: wrong_assumption
detected_by: ci
what_happened: tests/browser/display-settings.mjs の settledCanvas は、4フレームおきの画像が一致したらカメラが止まったとみなした。プリセットの適用後、カメラは約650msの間静止してから断面へ向かう。その静止中に止まったと判定すると、後の画像比較が一致しない。CI の build ジョブが「Split lengths did not clear after moving off the cut point.」で失敗した。親の push 前の確認では失敗せず、見つけられなかった。
root_cause: 文脈不足
impact: CI の失敗1回、テストの修正と再レビュー
preventable_by: doc
improvement: docs/L2_development/test.md に、ブラウザテストでカメラの停止を待つ方法（時間指定の移動が終わった後、投影座標が変わらなくなるまで待つ）を書く
status: open
