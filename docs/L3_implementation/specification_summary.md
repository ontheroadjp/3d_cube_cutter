# 実装仕様サマリ

Status: Active
Summary: ファイル横断の実装仕様とアーキテクチャ上の設計判断。AI 調査の主起点。

## 全体の流れ

`App`（`main.ts`）は各モジュールの生成・接続と描画ループだけを受け持つ。操作の処理と状態は、責務ごとのコントローラーが持つ。

```text
UI (React) --globalThis.__engine--> SceneController など --> CutService --> Cutter / computeCutState
                                     ^                                        |
                                     |                                        v
                  SceneController.handleEngineEvent <--通知-- ObjectModelManager (ObjectModel)
                                     |
                                     v
                         Cube / Cutter / NetManager の表示
```

根拠: 組み立て `main.ts:44-114`、初期化 `main.ts:116-126`、描画ループ `main.ts:180-188`、通知の処理 `js/app/SceneController.ts:239-262`

| モジュール | 責務 | 根拠 |
|---|---|---|
| `SceneController` | 切断・反転・リセット・寸法・頂点名・表示設定・モード、モデル通知の反映 | `js/app/SceneController.ts:41-273` |
| `ViewportLayout` | パネルの開閉とウィンドウに合わせた canvas の配置 | `js/app/ViewportLayout.ts:22-70` |
| `CameraController` | カメラの移動・奥行き・ズーム、画面座標への投影と Raycaster | `js/camera/CameraController.ts:30-196` |
| `NetController` | 展開計画、開閉、ステップ再生、閉じた後に行う処理の待機 | `js/net/NetController.ts:25-451` |
| `PointerInput` | タップ・ホバーと、切断点の吸着 | `js/interaction/PointerInput.ts:41-198` |
| `PresetController` | 標準プリセットの適用、ユーザープリセットの保存・適用・編集・削除 | `js/presets/PresetController.ts:42-152` |
| `LearningController` | 学習手順の進行と状態の保持、補助線と面の表示 | `js/learning/LearningController.ts:58-292` |
| `DebugLogger` | デバッグログ | `js/app/DebugLogger.ts:29-101` |

互いに呼び合うモジュールは、`App` がコールバックを渡して接続する（根拠: `main.ts:70-113`）。

UI とエンジンは import で直接結ばず、`globalThis` 上の関数で接続する。

- UI → エンジン: `globalThis.__engine` のメソッド。UI は `getEngine()` で取得する（根拠: `main.ts:128-178`、`js/engineApi.ts:96-100`）
- エンジン → UI: `__setExplanation`、`__setLearningState`、`__setUiMode`、`__setNetVisible` など、React 側が登録する関数（根拠: `js/engineApi.ts:81-94`、`js/ui/reactApp.ts:46-88`、`js/ui/side_panel.ts:158-195`、`js/ui/learning_panel.ts:97-106`）

両方向の型は `js/engineApi.ts` だけで定義する。`EngineApi` のメソッドはすべて必須なので、実装の漏れも UI 側の誤った呼び出しも型チェックで検出できる（根拠: `js/engineApi.ts:35-94`）。

## ObjectModel

`ObjectModel` は元の立体・切断入力・表示設定・派生情報の層に分かれる（根拠: `js/model/objectModel.ts:155-164`）。

| 層 | 内容 | 根拠 |
|---|---|---|
| `ssot` | 元の立体の頂点・辺・面の構造と寸法（切断や反転でも書き換えない） | `js/model/objectModel.ts:10-31` |
| `cutInput` | 切断入力（`snapIds`・`inverted`） | `js/model/objectModel.ts:89-92` |
| `presentation` | 表示設定と、要素ごとの選択・切断フラグ | `js/model/objectModel.ts:35-64` |
| `derived` | 切断結果（派生立体・表示メタデータ・トポロジ索引・断面情報）、展開状態、隣接関係の索引 | `js/model/objectModel.ts:115-151` |

座標は `ssot` に含めない。座標を正にすると誤差で構造が崩れるため、必要なときに `GeometryResolver` が ID から計算する（根拠: `js/geometry/GeometryResolver.ts:52-72`）。

`ObjectModelManager` が更新と通知を担い、`SSOT_UPDATED`、`CUT_RESULT_UPDATED`、`NET_DERIVED_UPDATED`、`ERROR` などを発行する。表示や 3D 展開の対象立体は `getActiveSolid()`、2D 展開図用の残存元面ビューは `getNetDisplaySolid()` で取得する（根拠: `js/model/objectModelManager.ts:69-74`、`js/model/objectModelManager.ts:388-423`）。

頂点名は `ssot` ではなく `presentation` が持つ。頂点名の変更は `refreshVertexLabels` で反映し、モデルを作り直さないため切断と展開の状態を保つ（根拠: `js/model/objectModelManager.ts:140-158`、`js/app/SceneController.ts:164-177`）。

## 構造 ID

| 種類 | 形式 | 例 |
|---|---|---|
| 頂点 | `V:<n>` | `V:0` |
| 辺 | `E:<a>-<b>`（a < b） | `E:0-1` |
| 面 | `F:<頂点番号の並び>` | `F:0-3-2-1` |
| 辺上の点 | `E:<a>-<b>@<分子>/<分母>` | `E:0-1@1/2` |
| 面の中心 | `F:<…>@center` | `F:0-3-2-1@center` |

根拠: `js/structure/structureModel.ts:16-53`、`js/geometry/snapPointId.ts:9-34`

元の立体の頂点番号は、立体の中心を原点として次の位置に対応する。0〜3 が底面、4〜7 がその真上である（根拠: `js/geometry/indexMap.ts:1-12`）。

| 番号 | x | y | z |
|---|---|---|---|
| 0 | − | − | + |
| 1 | + | − | + |
| 2 | + | − | − |
| 3 | − | − | − |
| 4 | − | + | + |
| 5 | + | + | + |
| 6 | + | + | − |
| 7 | − | + | − |

同じ点が複数の表記を持たないように、辺の向きと分数を正規化し、端点は頂点 ID に置き換える（根拠: `js/geometry/snapPointId.ts:59-128`）。

## 切断

1. canvas 上で始まった主ボタン操作を window の Pointer Events で追跡する。開始位置から 10 CSS px を超える移動・複数指操作・キャンセルでは選択しない。基準面選択中は面を選ぶ。それ以外では切断モードかつ自由操作時だけ点を追加する（根拠: `js/interaction/PointerInput.ts:51-100`、`js/interaction/touchPicking.ts:1-34`）。
2. タッチは終了位置から 22 CSS px 以内の最も近い頂点、なければ辺を選ぶ。最短距離との差が 1 CSS px 未満なら手前を優先する。マウス・ペンは Raycaster を使う。辺上では、1 cm 刻み・1/3・1/2・2/3・両端のうち最も近い点に吸着し、ID と座標を同じ整数比から求める。両端は頂点として扱う。一直線上の3点は拒否し、有効な3点目で切断する（根拠: `js/interaction/PointerInput.ts:73-197`、`js/geometry/measurement.ts:65-84`、`js/interaction/touchPicking.ts:35-64`）。
3. `computeCutState`（`js/cutter/CutComputation.ts`）が `js/geometry/rational.ts` の `BigInt` 厳密有理数演算（epsilon・1/1000 丸めなし）を用いて、正規化座標上で平面・頂点の表裏・既約分数の辺交点・クリップ済み元面・未対半辺サイクルからの断面多角形・隣接関係を一括計算する。一直線上または立体内部を分割しない平面（既存面と一致する場合など）や `Number.MAX_SAFE_INTEGER` を超える分数は `null` を返す（根拠: `js/cutter/CutComputation.ts:231-538`、`js/geometry/rational.ts:6-229`）。
4. `Cutter.cut` は `computeCutState` の単一結果を使って輪郭・マーカー・辺ハイライトおよび CSG メッシュ（取り除いた側表示用）を更新する。切断できない場合は `CutService` が選択をリセットし警告メッセージを表示する（根拠: `js/Cutter.ts:176-249`、`js/cutter/CutService.ts:40-58`）。
5. `syncCutState` が切断入力を `cutInput` に、切断結果と派生立体を `derived.cut` に反映して `CUT_RESULT_UPDATED` を通知する（根拠: `js/model/objectModelManager.ts:476-658`）。
6. 解説文は、モデルに反映した `cutInput` と `outlineRefs`、`presentation` の頂点名、次に述べる計測の形の名前から生成し、計測結果と一緒に UI へ渡す。頂点名を変えたときも作り直す（根拠: `js/cutter/CutService.ts:81-97`、`js/app/SceneController.ts:164-177`）。

### 体積・断面積・形の名前

`measureCut` が、残した立体の面（`derived.cut.facePolygons`）と `ssot` の寸法から、両方の立体の体積と全体に対する割合、断面積の2乗、断面の形の名前を求める。すべて有理数で計算し、許容値を使わない（根拠: `js/geometry/cutMeasurement.ts:81-128`）。

- 割合は正規化座標での符号付き体積から求めるため、寸法によらない。体積は割合に元の立体の体積を掛けた値である（根拠: `js/geometry/cutMeasurement.ts:101-125`）。
- 断面積は無理数になることがあるため、2乗した値で持つ。表示では、2乗が有理数の平方なら正確な値、そうでなければ「約」を付けた小数にする。桁数の多い分数や比も「約」を付けて概数にする（根拠: `js/geometry/measurement.ts:31-63`）。
- 形の名前は実際の寸法での辺の長さ・平行・直角から決める。そのため、同じ切断点でも寸法によって名前が変わる（根拠: `js/geometry/cutMeasurement.ts:50-79`）。解説文では、正方形を「正方形（長方形の特別な形）」と書く（根拠: `js/education/explanationGenerator.ts:98-135`）。

解説文と計測結果は `UIManager.setExplanation` の1回の呼び出しで置き換える。計測を渡さない呼び出しでは前の計測が消えるため、古い値は残らない（根拠: `js/UIManager.ts:66-69`、`js/ui/reactApp.ts:23-73`）。

### 表示とカメラ

残る立体は `Cube` がモデルのアクティブ立体（`derived.cut?.solid ?? ssot`）から描くため、CSG の結果メッシュは非表示にし、取り除いた側の表示だけに CSG メッシュを使う（根拠: `js/Cutter.ts:229-233`、`js/Cube.ts:139-149`）。

標準プリセットの適用後は、断面が見える側へカメラを動かす。切断平面の法線は入力点から決まり、残す側を表さない。そのため `Cutter.getCutFaceNormal` が、残した側に応じて立体の外を向く法線を複製して返す。反転操作ではカメラを動かさない（根拠: `js/Cutter.ts:120-127`、`js/presets/PresetController.ts:49-62`、`js/app/SceneController.ts:91-97`）。

切断後も `ssot` は元の立体のまま変更せず、派生立体（`derived.cut.solid`）に新しい仮想頂点（`V:1000` から連番）と元辺上の位置の対応（`vertexSnapMap`）を保持する（根拠: `js/model/objectModelManager.ts:476-607`）。反転時も `syncFromCube` で作り直さず、不変の `ssot` と反転フラグから再導出する（根拠: `js/app/SceneController.ts:91-97`）。

## 表示の同期

`Cube.syncWithModel` は、アクティブ立体の構造・`vertexSnapMap`・寸法から作ったハッシュが前回と同じなら何もしない。通知のたびに全体を作り直して展開図の面の姿勢を壊さないためである（根拠: `js/Cube.ts:159-191`、`js/Cube.ts:297-312`）。頂点名は別のハッシュで比べ、変わったときは頂点の表示だけを更新する（根拠: `js/Cube.ts:314-317`）。表示設定はすべて `applyDisplayToView` と `applyCutDisplayToView` がその場で反映する。辺の長さは `Cube` 側で表示モードと分割表示による一時抑制を合成し、`showCutPoints` は切断後のみ選択点の印にも適用する（根拠: `js/model/objectModelManager.ts:219-260`、`js/Cube.ts:791-811`）。

辺の長さは小数2桁までを基本に表示し、整数でない値が整数に見える場合は桁を増やす（根拠: `js/geometry/measurement.ts:21-29`）。ラベルの描画幅は文字幅に合わせる（根拠: `js/utils.ts:7-27`）。

寸法の変更は、設定画面・ユーザープリセット・学習問題の開始で `SceneController.configureCube` を共用する。有限の正数でない寸法は、現在の場面を変えずに拒否する。リセットは古いモデルを再同期するため、寸法の設定より先に行う（根拠: `js/app/SceneController.ts:137-162`）。`lx` は幅、`ly` は高さ、`lz` は奥行きである（根拠: `js/geometry/GeometryResolver.ts:61-70`、`js/ui/side_panel.ts:951-999`）。

## 展開図

1. 基準面を選ぶと `NetController.open` が `NetPlan` を作る。切断面は展開の対象から除く（根拠: `js/net/NetController.ts:173-210`）。
2. `generateNetPlan` は基準面から幅優先で隣の面をたどり、共有辺をヒンジにする。つながらない面は警告し、ヒンジなしで順序の末尾に加える（根拠: `js/net/NetManager.ts:126-209`）。
3. 開く前に、基準面に合わせた向きへカメラを動かし、展開後の全体が収まるズームに変える。面を開くのは、カメラが止まった後の別の操作である（根拠: `js/net/NetController.ts:71-76`、`js/net/NetController.ts:181-194`、`js/net/netCameraPose.ts:83-104`、`js/camera/CameraController.ts:149-162`）。
4. `buildNetUnfoldSpec` が計画を `AnimationSpec` に変換し、`AnimationPlayer` が再生する（根拠: `js/animation/netUnfoldSpec.ts:16-71`、`js/animation/AnimationPlayer.ts:57-122`）。
5. `Cube.applyNetPlan` が親の面から順に回転を適用する。角度は `AnimationSpec` の値ではなく、面の法線から計算する（根拠: `js/Cube.ts:193-290`）。

閉じるときは同じ仕様を使い、進捗を反転する（根拠: `js/net/NetController.ts:256-272`、`js/net/NetController.ts:391-395`）。

リセット・プリセットの適用・寸法の変更は `whenFolded` を通す。展開図が表示中なら閉じ始め、閉じ終わってから、場面のリセットと適用を1つの処理として実行する。待機できる処理は1つで、後の操作が前の操作を置き換える。展開中・ステップ再生中は閉じ終わりを待てないため、すぐに実行する（根拠: `js/net/NetController.ts:125-144`、`js/net/NetController.ts:289-296`）。

展開を始めると切断の表示を隠し、折り畳み完了・ステップ再生終了・リセットのときに表示設定に従って戻す（根拠: `js/net/NetController.ts:242-282`、`js/app/SceneController.ts:99-104`）。

`AnimationSpec` の型と検証は9種類のアクションを受け付けるが、展開で実行するのは `rotateFace`、`moveCamera`、`setVisibility` だけで、他は無視する（根拠: `js/animation/AnimationSpec.ts:25-34`、`js/net/NetController.ts:391-408`）。
`NetManager` の 2D 表示は無効化されている（根拠: `main.ts:56`）。

## UI の状態

`SceneController` が、独立した2種類のモードを持つ。

| 変数 | 値 | 役割 |
|---|---|---|
| `uiMode` | `rotate` / `cut` / `net` | メッセージ領域の下のバー。`cut` では回転操作を止める（`js/app/SceneController.ts:207-219`） |
| `mode` | `free` / `preset` / `learning` / `settings` | サイドパネル。`free` かつ `uiMode` が `cut` のときだけ切断点を選べる（`js/app/SceneController.ts:76-78`、`js/app/SceneController.ts:199-205`、`js/interaction/PointerInput.ts:79`） |

画面の操作部品は React が描く。`UIManager` は、表示状態の保持、選択数、通知、解説文と計測結果の React への受け渡しだけを行う（根拠: `js/UIManager.ts:5-70`）。

## 学習モード

進行状態は `LearningController` だけが持ち、変わるたびに `__setLearningState` で知らせる。学習パネルは受け取った状態を表示するだけなので、リセットや展開図の操作で問題が中断しても表示がずれない（根拠: `js/learning/LearningController.ts:57-69`、`js/learning/LearningController.ts:123-126`、`js/ui/learning_panel.ts:97-116`）。状態は一覧（`list`）・進行中（`active`）・完了（`finished`）の3種類である（根拠: `js/engineApi.ts:23-33`）。

1. 開始: 問題文は頂点名 A〜H の立方体を前提とするため、一辺 8 cm・標準の頂点名の立方体に作り直してから手順を準備する。`configureCube` の `onApplied` を使うので、展開図が閉じるのを待つ。元の寸法と頂点名には自動で戻さない（根拠: `main.ts:90-98`、`js/learning/LearningController.ts:71-74`）。
2. 準備: 切断線は副作用のない `computeCutState` で求める。`Cutter` を使うと、解く前に答えの辺が強調され、反転もできてしまうためである（根拠: `js/learning/LearningController.ts:128-145`）。
3. 進行: 点の書き込み、線引き、切断の順に1手順ずつ進む。線を引いている間は次へ進めない。展開図の表示中は進めず、閉じるよう案内する（根拠: `js/learning/LearningController.ts:76-99`、`js/learning/LearningController.ts:147-151`）。
4. 切断: 最後の手順と「今すぐ切断」は同じ `finish` を使う。線の描画中に切断・やり直し・中断をすると描画を取り消し、後から終わった描画は状態を変えない（根拠: `js/learning/LearningController.ts:86-121`）。

切断前にパネルを離れると、書き込みと補助線が残らないよう場面をリセットする。切断後に離れたときは結果を残す（根拠: `js/app/SceneController.ts:199-205`）。

## ユーザープリセット

`UserPresetState` には寸法・頂点ラベル・切断点・反転・切断結果・表示設定を保存する（根拠: `js/types.ts:76-86`）。切断点は座標ではなく構造 ID で保存し、適用時は寸法と頂点名を反映してから、`CutService.restorePresetCut` が全 `snapPoints` を座標解決前に `BigInt` 検査したうえで、保存済みの `cut.result` を使わず `snapPoints` と `inverted` から切断を再計算する（根拠: `js/presets/userPresetState.ts:34-41`、`js/cutter/CutService.ts:99-127`、`js/presets/PresetController.ts:124-137`）。

保存先は IndexedDB の `3d_cube_cutter` / `user_presets`（版 1、キー `id`）。使えない環境では何も保存しないアダプタに切り替える（根拠: `js/storage/storageAdapter.ts:16-43`、`js/presets/PresetController.ts:34-37`）。

## 実行時依存とビルド構成

Compose のビルド・型チェック・テストは、読み取り専用の `/app/src` でホストのソースと設定を読み、親の `/app/node_modules` にインストールした依存を使う。ホスト側に `node_modules` がある場合はそちらが優先される。Vite の出力先は別 volume の `/app/dist` である（根拠: `Dockerfile:2-4`、`compose.yaml:5-10`）。

ブラウザ向けビルド（Vite）と型チェック・テスト（TypeScript / Vitest）は、すべて `package-lock.json` から同一バージョンの依存を解決する（根拠: `package.json:10-15`、`package.json:36-44`、`index.html:281`）。

| ライブラリ | 解決バージョン（`package-lock.json`） |
|---|---|
| three | 0.182.0 |
| three-bvh-csg | 0.0.19 |
| three-mesh-bvh | 0.10.1 |
| react / react-dom | 19.3.1 |

- `index.html` は `/main.ts` をエントリとして読み込み、import map や JS CDN（Bootstrap JS・unpkg・esm.sh）は使用しない（根拠: `index.html:281`）。
- 通知アラートの消去（`UIManager.showMessage`）は `globalThis.bootstrap` に依存せず、タイマーおよび `.btn-close` のクリックで要素を直接削除する（根拠: `js/UIManager.ts:41-64`）。
- 静的画像（`images/kokuban_9slice.png`）は Vite ビルド時に `dist/assets/` へ出力・参照書き換えされる（根拠: `index.html:57`、`vite.config.js:1-8`）。

## 設計仕様・ポリシーとの差

`docs/L0_philosophy/` と `docs/L1_specification/` を読むときは、次の差に注意する。

- 切断の入力（3点）は切断実行時に `ObjectModel.cutInput` へ反映されるが、選択途中の状態は引き続き `SelectionManager` が保持する（根拠: `docs/L1_specification/object_3d_model/01_ssot.md:34-38`、`js/SelectionManager.ts:132-134`、`js/model/objectModel.ts:89-92`）。
- 切断計算自体は `BigInt` 厳密有理数で epsilon を使わないが、選択時の同一直線チェックや展開カメラ制御などの入力・描画補助には浮動小数点の許容値を用いる（根拠: `js/cutter/CutComputation.ts:224-235`、`js/interaction/PointerInput.ts:141-148`）。
