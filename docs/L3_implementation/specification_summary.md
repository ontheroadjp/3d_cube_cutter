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

根拠: 組み立て `main.ts:333-360`、初期化 `main.ts:363-428`、通知の処理 `main.ts:430-473`

UI とエンジンは import で直接結ばず、`globalThis` 上の関数で接続する。

- UI → エンジン: `globalThis.__engine` のメソッド（根拠: `main.ts:367-411`）
- エンジン → UI: `__setExplanation`、`__setUiMode`、`__setNetVisible` など、React 側が登録する関数（根拠: `js/ui/reactApp.ts:83-92`、`js/ui/side_panel.ts:260-268`）

`__engine` の型は UI 側の2ファイルに重複して定義され、メソッドはすべて省略可能である。そのため、API の変更漏れは型チェックだけでは検出しきれない（根拠: `js/ui/reactApp.ts:16-63`、`js/ui/side_panel.ts:6-51`）。

## ObjectModel

`ObjectModel` は元の立体・切断入力・表示設定・派生情報の層に分かれる（根拠: `js/model/objectModel.ts:169-178`）。

| 層 | 内容 | 根拠 |
|---|---|---|
| `ssot` | 元の立体の頂点・辺・面の構造と寸法（切断や反転でも書き換えない） | `js/model/objectModel.ts:10-31` |
| `cutInput` | 切断入力（`snapIds`・`inverted`） | `js/model/objectModel.ts:89-92` |
| `presentation` | 表示設定と、要素ごとの選択・切断フラグ | `js/model/objectModel.ts:35-64` |
| `derived` | 切断結果（派生立体・表示メタデータ・トポロジ索引・断面情報）、展開状態、隣接関係の索引 | `js/model/objectModel.ts:115-165` |

座標は `ssot` に含めない。座標を正にすると誤差で構造が崩れるため、必要なときに `GeometryResolver` が ID から計算する（根拠: `js/geometry/GeometryResolver.ts:52-72`）。

`ObjectModelManager` が更新と通知を担い、`SSOT_UPDATED`、`CUT_RESULT_UPDATED`、`NET_DERIVED_UPDATED`、`ERROR` などを発行する。表示や 3D 展開の対象立体は `getActiveSolid()`、2D 展開図用の残存元面ビューは `getNetDisplaySolid()` で取得する（根拠: `js/model/objectModelManager.ts:69-74`、`js/model/objectModelManager.ts:388-423`）。

頂点名は `ssot` ではなく `presentation` が持つ。頂点名の変更は `refreshVertexLabels` で反映し、モデルを作り直さないため切断と展開の状態を保つ（根拠: `js/model/objectModelManager.ts:140-158`）。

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

1. canvas 上で始まった主ボタン操作を window の Pointer Events で追跡する。開始位置から 10 CSS px を超える移動・複数指操作・キャンセルでは選択しない。基準面選択中は面を選ぶ。それ以外では切断モードかつ自由操作時だけ点を追加する（根拠: `main.ts:518-531,902-918`、`js/interaction/touchPicking.ts:1-34`）。
2. タッチは終了位置から 22 CSS px 以内の最も近い頂点、なければ辺を選ぶ。最短距離との差が 1 CSS px 未満なら手前を優先する。マウス・ペンは Raycaster を使う。辺上では、1 cm 刻み・1/3・1/2・2/3・両端のうち最も近い点に吸着し、ID と座標を同じ整数比から求める。両端は頂点として扱う。一直線上の3点は拒否し、有効な3点目で切断する（根拠: `main.ts:877-1021`、`js/geometry/measurement.ts:28-47`、`js/interaction/touchPicking.ts:35-64`）。
3. `computeCutState`（`js/cutter/CutComputation.ts`）が `js/geometry/rational.ts` の `BigInt` 厳密有理数演算（epsilon・1/1000 丸めなし）を用いて、正規化座標上で平面・頂点の表裏・既約分数の辺交点・クリップ済み元面・未対半辺サイクルからの断面多角形・隣接関係を一括計算する。一直線上または立体内部を分割しない平面（既存面と一致する場合など）や `Number.MAX_SAFE_INTEGER` を超える分数は `null` を返す（根拠: `js/cutter/CutComputation.ts:231-538`、`js/geometry/rational.ts:22-177`）。
4. `Cutter.cut` は `computeCutState` の単一結果を使って輪郭・マーカー・辺ハイライトおよび CSG メッシュ（取り除いた側表示用）を更新する。切断できない場合は `CutService` が選択をリセットし警告メッセージを表示する（根拠: `js/Cutter.ts:176-249`、`js/cutter/CutService.ts:39-57`）。
5. `syncCutState` が切断入力を `cutInput` に、切断結果と派生立体を `derived.cut` に反映して `CUT_RESULT_UPDATED` を通知する（根拠: `js/model/objectModelManager.ts:476-658`）。
6. 解説文は、モデルに反映した `cutInput` と `outlineRefs`、`presentation` の頂点名から生成して UI に渡す。頂点名を変えたときも作り直す（根拠: `js/cutter/CutService.ts:80-94`、`main.ts:1459-1478`）。

残る立体は `Cube` がモデルのアクティブ立体（`derived.cut?.solid ?? ssot`）から描くため、CSG の結果メッシュは非表示にし、取り除いた側の表示だけに CSG メッシュを使う（根拠: `js/Cutter.ts:229-233`、`js/Cube.ts:139-149`）。

標準プリセットの適用後は、断面が見える側へカメラを動かす。切断平面の法線は入力点から決まり、残す側を表さない。そのため `Cutter.getCutFaceNormal` が、残した側に応じて立体の外を向く法線を複製して返す。反転操作ではカメラを動かさない（根拠: `js/Cutter.ts:120-127`、`main.ts:1203-1220`、`main.ts:2293-2298`）。

切断後も `ssot` は元の立体のまま変更せず、派生立体（`derived.cut.solid`）に新しい仮想頂点（`V:1000` から連番）と元辺上の位置の対応（`vertexSnapMap`）を保持する（根拠: `js/model/objectModelManager.ts:476-607`）。反転時も `syncFromCube` で作り直さず、不変の `ssot` と反転フラグから再導出する（根拠: `main.ts:2293-2298`）。

## 表示の同期

`Cube.syncWithModel` は、アクティブ立体の構造・`vertexSnapMap`・寸法・一部の表示設定から作ったハッシュが前回と同じなら何もしない。通知のたびに全体を作り直さないためである（根拠: `js/Cube.ts:155-187`、`js/Cube.ts:292-307`）。頂点名は別のハッシュで比べ、変わったときは頂点の表示だけを更新する（根拠: `js/Cube.ts:309-312`）。ハッシュに含まれない面の色や切断面の表示は、`applyDisplayToView` と `applyCutDisplayToView` が個別に反映する（根拠: `js/model/objectModelManager.ts:218-257`）。

辺の長さは小数2桁までを基本に表示し、整数でない値が整数に見える場合は桁を増やす（根拠: `js/geometry/measurement.ts:18-26`）。ラベルの描画幅は文字幅に合わせる（根拠: `js/utils.ts:7-27`）。

寸法の変更は、設定画面とユーザープリセットで `applyCubeConfiguration` を共用する。有限の正数でない寸法は、現在の場面を変えずに拒否する。リセットは古いモデルを再同期するため、寸法の設定より先に行う（根拠: `main.ts:820-848`）。`lx` は幅、`ly` は高さ、`lz` は奥行きである（根拠: `js/geometry/GeometryResolver.ts:61-70`、`js/ui/side_panel.ts:1186-1209`）。

## 展開図

1. 基準面を選ぶと `openNetWithRoot` が `NetPlan` を作る。切断面は展開の対象から除く（根拠: `main.ts:2615-2639`）。
2. `generateNetPlan` は基準面から幅優先で隣の面をたどり、共有辺をヒンジにする。つながらない面は警告し、ヒンジなしで順序の末尾に加える（根拠: `js/net/NetManager.ts:126-209`）。
3. `buildNetUnfoldSpec` が計画を `AnimationSpec` に変換し、`AnimationPlayer` が再生する（根拠: `js/animation/netUnfoldSpec.ts:16-71`、`js/animation/AnimationPlayer.ts:57-122`）。
4. `Cube.applyNetPlan` が親の面から順に回転を適用する。角度は `AnimationSpec` の値ではなく、面の法線から計算する（根拠: `js/Cube.ts:193-290`）。

閉じるときは同じ仕様を使い、進捗を反転する（根拠: `main.ts:1590-1600`）。

リセット・プリセットの適用・寸法の変更は `whenNetFolded` を通す。展開図が表示中なら閉じ始め、閉じ終わってから、場面のリセットと適用を1つの処理として実行する。待機できる処理は1つで、後の操作が前の操作を置き換える。展開中・ステップ再生中・旧方式では閉じ終わりを待てないため、すぐに実行する。閉じる途中で `AnimationSpec` を無効にした場合も、待機中の処理をその場で実行する（根拠: `main.ts:616-648`、`main.ts:1570-1578`、`main.ts:2023-2029`）。

展開を始めると切断の表示を隠し、閉じ終わったときとリセットのときに表示設定に従って戻す（根拠: `main.ts:659-663`）。

`AnimationSpec` の型と検証は9種類のアクションを受け付けるが、展開で実行するのは `rotateFace`、`moveCamera`、`setVisibility` だけで、他は無視する（根拠: `js/animation/AnimationSpec.ts:25-34`、`main.ts:1580-1637`）。
設定で `AnimationSpec` を無効にすると旧方式の処理に切り替わる（根拠: `main.ts:1977-1981`、`main.ts:2005-2009`）。
`NetManager` の 2D 表示は無効化されている（根拠: `main.ts:343`）。

## UI の状態

独立した2種類のモードがある。

| 変数 | 値 | 役割 |
|---|---|---|
| `uiMode` | `rotate` / `cut` / `net` | メッセージ領域の下のバー。`cut` では回転操作を止める（`main.ts:1117-1135`） |
| `currentMode` | `free` / `preset` / `learning` / `settings` | サイドパネル。`free` かつ `uiMode` が `cut` のときだけ切断点を選べる（`main.ts:902-918`、`main.ts:1168-1191`） |

`UIManager` には旧 UI の DOM 操作が残るが、`react-side-panel-root` があると無効になる。現在の `index.html` では常に React 側を使う（根拠: `main.ts:334-335`、`index.html:280`）。

## ユーザープリセット

`UserPresetState` には寸法・頂点ラベル・切断点・反転・切断結果・表示設定を保存する（根拠: `js/types.ts:76-86`）。切断点は座標ではなく構造 ID で保存し、適用時は寸法と頂点名を反映してから、`CutService.restorePresetCut` が全 `snapPoints` を座標解決前に `BigInt` 検査したうえで、保存済みの `cut.result` を使わず `snapPoints` と `inverted` から切断を再計算する（根拠: `js/presets/userPresetState.ts:34-41`、`js/cutter/CutService.ts:96-124`、`main.ts:858-874`）。

保存先は IndexedDB の `3d_cube_cutter` / `user_presets`（版 1、キー `id`）。使えない環境では何も保存しないアダプタに切り替える（根拠: `js/storage/storageAdapter.ts:16-43`、`main.ts:484-488`）。

## 実行時依存とビルド構成

Compose のビルド・型チェック・テストは、読み取り専用の `/app/src` でホストのソースと設定を読み、親の `/app/node_modules` にインストールした依存を使う。ホスト側に `node_modules` がある場合はそちらが優先される。Vite の出力先は別 volume の `/app/dist` である（根拠: `Dockerfile:2-4`、`compose.yaml:5-10`）。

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

- **学習モードが画面にない**: `docs/L1_project/project_overview.md` を参照する。

## 設計仕様・ポリシーとの差

`docs/L0_philosophy/` と `docs/L1_specification/` を読むときは、次の差に注意する。

- 切断の入力（3点）は切断実行時に `ObjectModel.cutInput` へ反映されるが、選択途中の状態は引き続き `SelectionManager` が保持する（根拠: `docs/L1_specification/object_3d_model/01_ssot.md:31-35`、`js/SelectionManager.ts:132-134`、`js/model/objectModel.ts:89-92`）。
- 切断計算自体は `BigInt` 厳密有理数で epsilon を使わないが、選択時の同一直線チェックや展開カメラ制御などの入力・描画補助には浮動小数点の許容値を用いる（根拠: `js/cutter/CutComputation.ts:224-235`、`main.ts:920-932`）。
