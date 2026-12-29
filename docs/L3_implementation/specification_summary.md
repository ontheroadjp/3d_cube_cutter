# 実装仕様サマリ

Status: Active
Summary: ファイル横断の実装仕様とアーキテクチャ上の設計判断。AI 調査の主起点。

## 全体の流れ

`App`（`main.ts`）が各モジュールを生成して接続し、モデルの変更通知を受けて表示を更新する。

```text
UI (React) --globalThis.__engine--> App --> CutService --> Cutter / computeCutState
                                     ^                          |
                                     |                          v
                      handleEngineEvent <--通知-- ObjectModelManager (ObjectModel)
                                     |
                                     v
                         Cube / Cutter / NetManager の表示
```

根拠: 組み立て `main.ts:327-354`、初期化 `main.ts:357-417`、通知の処理 `main.ts:419-453`

UI とエンジンは import で直接結ばず、`globalThis` 上の関数で接続する。

- UI → エンジン: `globalThis.__engine` のメソッド（根拠: `main.ts:361-400`）
- エンジン → UI: `__setExplanation`、`__setUiMode`、`__setNetVisible` など、React 側が登録する関数（根拠: `js/ui/reactApp.ts:83-92`、`js/ui/side_panel.ts:260-268`）

`__engine` の型は UI 側の2ファイルに重複して定義され、メソッドはすべて省略可能である。そのため、API の変更漏れは型チェックだけでは検出しきれない（根拠: `js/ui/reactApp.ts:16-63`、`js/ui/side_panel.ts:6-51`）。

## ObjectModel

`ObjectModel` は3層に分かれる（根拠: `js/model/objectModel.ts:152-160`）。

| 層 | 内容 | 根拠 |
|---|---|---|
| `ssot` | 頂点・辺・面の構造と寸法 | `js/model/objectModel.ts:10-31` |
| `presentation` | 表示設定と、要素ごとの選択・切断フラグ | `js/model/objectModel.ts:35-64` |
| `derived` | 切断結果、展開状態、隣接関係の索引 | `js/model/objectModel.ts:102-148` |

座標は `ssot` に含めない。座標を正にすると誤差で構造が崩れるため、必要なときに `GeometryResolver` が ID から計算する（根拠: `js/geometry/GeometryResolver.ts:52-72`）。

`ObjectModelManager` が更新と通知を担い、`SSOT_UPDATED`、`CUT_RESULT_UPDATED`、`NET_DERIVED_UPDATED`、`ERROR` などを発行する（根拠: `js/model/objectModelManager.ts:61-66`）。

## 構造 ID

| 種類 | 形式 | 例 |
|---|---|---|
| 頂点 | `V:<n>` | `V:0` |
| 辺 | `E:<a>-<b>`（a < b） | `E:0-1` |
| 面 | `F:<頂点番号の並び>` | `F:0-3-2-1` |
| 辺上の点 | `E:<a>-<b>@<分子>/<分母>` | `E:0-1@1/2` |
| 面の中心 | `F:<…>@center` | `F:0-3-2-1@center` |

根拠: `js/structure/structureModel.ts:16-53`、`js/geometry/snapPointId.ts:9-34`

同じ点が複数の表記を持たないように、辺の向きと分数を正規化し、端点は頂点 ID に置き換える（根拠: `js/geometry/snapPointId.ts:59-128`）。

## 切断

1. ポインタ位置から頂点または辺を選ぶ。辺上では始点からの長さを整数に丸めた位置へ吸着する（根拠: `main.ts:868-948`）。
2. 3点目で `CutService.executeCut` を呼ぶ。一直線上に並ぶ3点は選択時に拒否する（根拠: `main.ts:809-828`）。
3. `Cutter.cut` が平面を求め、CSG で残る側と取り除く側のメッシュを作る。頂点数の多い側を残し、反転指定で入れ替える（根拠: `js/Cutter.ts:278-324`）。
4. `computeCutState` が面ごとに平面で多角形を切り分け、断面・隣接関係・切断線を構造 ID で返す（根拠: `js/cutter/CutComputation.ts:35-325`）。
5. `syncCutState` がモデルへ反映し、通知する（根拠: `js/model/objectModelManager.ts:536-573`）。
6. 解説文を生成して UI に渡す（根拠: `js/cutter/CutService.ts:76-81`）。

構造計算と CSG の両方を行うが、モデルに入れるのは構造計算の結果である。構造計算が失敗した場合だけ `Cutter` 側の結果を使う（根拠: `js/cutter/CutService.ts:57-74`）。残る立体は `Cube` がモデルから描くため、CSG の結果メッシュは非表示にする（根拠: `js/Cutter.ts:319-321`）。取り除いた側の表示には CSG のメッシュを使う（根拠: `js/Cutter.ts:1081-1085`）。

切断後は `ssot` の頂点・辺・面が切断後の立体で上書きされる。新しい頂点には `V:1000` からの番号を割り当て、元の辺上の位置との対応を `vertexSnapMap` に残す（根拠: `js/model/objectModelManager.ts:391-534`）。
元の立体に戻すときは `syncFromCube` で作り直す。反転も、作り直してから同じ3点で再度切断する（根拠: `main.ts:2251-2258`）。

## 表示の同期

`Cube.syncWithModel` は、構造・寸法・一部の表示設定から作ったハッシュが前回と同じなら何もしない。通知のたびに全体を作り直さないためである（根拠: `js/Cube.ts:141-165`、`js/Cube.ts:270-279`）。ハッシュに含まれない面の色や切断面の表示は、`applyDisplayToView` と `applyCutDisplayToView` が個別に反映する（根拠: `js/model/objectModelManager.ts:184-223`）。

## 展開図

1. 基準面を選ぶと `openNetWithRoot` が `NetPlan` を作る。切断面は展開の対象から除く（根拠: `main.ts:2575-2599`）。
2. `generateNetPlan` は基準面から幅優先で隣の面をたどり、共有辺をヒンジにする。つながらない面は警告し、ヒンジなしで順序の末尾に加える（根拠: `js/net/NetManager.ts:126-209`）。
3. `buildNetUnfoldSpec` が計画を `AnimationSpec` に変換し、`AnimationPlayer` が再生する（根拠: `js/animation/netUnfoldSpec.ts:16-71`、`js/animation/AnimationPlayer.ts:57-122`）。
4. `Cube.applyNetPlan` が親の面から順に回転を適用する。角度は `AnimationSpec` の値ではなく、面の法線から計算する（根拠: `js/Cube.ts:171-268`）。

閉じるときは同じ仕様を使い、進捗を反転する（根拠: `main.ts:1546-1554`）。

`AnimationSpec` の型と検証は9種類のアクションを受け付けるが、展開で実行するのは `rotateFace`、`moveCamera`、`setVisibility` だけで、他は無視する（根拠: `js/animation/AnimationSpec.ts:25-34`、`main.ts:1545-1590`）。
設定で `AnimationSpec` を無効にすると旧方式の処理に切り替わる（根拠: `main.ts:1931-1935`、`main.ts:1959-1963`）。
`NetManager` の 2D 表示は無効化されている（根拠: `main.ts:337`）。

## UI の状態

独立した2種類のモードがある。

| 変数 | 値 | 役割 |
|---|---|---|
| `uiMode` | `rotate` / `cut` / `net` | メッセージ領域の下のバー。`cut` では回転操作を止める（`main.ts:1050-1068`） |
| `currentMode` | `free` / `preset` / `learning` / `settings` | サイドパネル。`free` のときだけ切断点を選べる（`main.ts:804-807`、`main.ts:1101-1124`） |

`UIManager` には旧 UI の DOM 操作が残るが、`react-side-panel-root` があると無効になる。現在の `index.html` では常に React 側を使う（根拠: `main.ts:328-329`、`index.html:280`）。

## ユーザープリセット

`UserPresetState` には寸法・頂点ラベル・切断点・反転・切断結果・表示設定を保存する（根拠: `js/types.ts:76-86`）。切断点は座標ではなく構造 ID で保存し、適用時に切断をやり直す（根拠: `js/presets/userPresetState.ts:34-41`、`main.ts:780-795`）。

保存先は IndexedDB の `3d_cube_cutter` / `user_presets`（版 1、キー `id`）。使えない環境では何も保存しないアダプタに切り替える（根拠: `js/storage/storageAdapter.ts:16-43`、`main.ts:464-468`）。

## 実行時依存とビルド構成

ブラウザ向けビルド（Vite）と型チェック・テスト（TypeScript / Vitest）は、すべて `package-lock.json` から同一バージョンの依存を解決する（根拠: `package.json:10-15`、`package.json:36-44`、`index.html:283`）。

| ライブラリ | 解決バージョン（`package-lock.json`） |
|---|---|
| three | 0.182.0 |
| three-bvh-csg | 0.0.19 |
| three-mesh-bvh | 0.10.1 |
| react / react-dom | 19.3.1 |

- `index.html` は `/main.ts` をエントリとして読み込み、import map や JS CDN（Bootstrap JS・unpkg・esm.sh）は使用しない（根拠: `index.html:283`）。
- 通知アラートの消去（`UIManager.showMessage`）は `globalThis.bootstrap` に依存せず、タイマーおよび `.btn-close` のクリックで要素を直接削除する（根拠: `js/UIManager.ts:548-571`）。
- 静的画像（`images/kokuban_9slice.png`）は Vite ビルド時に `dist/assets/` へ出力・参照書き換えされる（根拠: `index.html:58`、`vite.config.js:1-8`）。

## 現在の制限

- **寸法が変わらない**: `Cube.createCube` が空実装のため、設定画面やプリセットからの寸法変更は反映されず、初期値の 8 のままになる（根拠: `js/Cube.ts:837-840`、`js/Cube.ts:852`、`main.ts:292`、`main.ts:1395-1402`）。
- **解説文に ID が出る**: 解説文の生成には `ssot` を渡すが、`ssot` の頂点はラベルを持たない。このため頂点名ではなく `V:0` や `E:1-5` が表示される（根拠: `js/cutter/CutService.ts:76-80`、`js/model/objectModel.ts:10-12`、`js/education/explanationGenerator.ts:14-46`）。
- **学習モードが画面にない**: `docs/L1_project/project_overview.md` を参照する。

## 設計仕様・ポリシーとの差

`docs/L0_philosophy/` と `docs/L1_specification/` を読むときは、次の差に注意する。

- 切断の入力（3点）は SSOT とされているが、`ssot` には含まれず `SelectionManager` が保持する（根拠: `docs/L1_specification/object_3d_model/01_ssot.md:31-35`、`js/SelectionManager.ts:131-133`）。
- 切断結果は派生情報とされているが、`ssot` 自体を上書きする（根拠: `docs/L1_specification/object_3d_model/01_ssot.md:39-48`、`js/model/objectModelManager.ts:505-507`）。
- epsilon 前提の判定は禁止とされているが、平面の表裏判定や交点の同一判定に許容誤差を使う（根拠: `docs/L0_philosophy/phylosophy.md:98`、`js/cutter/CutComputation.ts:111-112`、`js/cutter/CutComputation.ts:176`）。
