# リポジトリ構造

Status: Active
Summary: ディレクトリ構造と各ディレクトリの責務（根拠付き）。

モノレポではなく、単一の npm パッケージである（根拠: `package.json:1-42`。workspaces の定義はない）。

## トップレベル

| パス | 責務 | 根拠 |
|---|---|---|
| `index.html` | 画面の骨組み、CSS、`/main.ts` エントリの読み込み | `index.html:283` |
| `main.ts` | アプリ本体。`App` クラスが各モジュールを組み立て、入力・描画ループ・展開を制御する | `main.ts:333-360`、`main.ts:3007-3008` |
| `js/` | 機能別モジュール | 次節 |
| `images/` | 黒板風の背景画像。例外指定した1枚以外は追跡対象外 | `.gitignore:12-13` |
| `scripts/` | 形状検証クラスと docs 用スクリプト | `scripts/GeometryValidator.ts:16`、`scripts/validate_docs.py:112` |
| `tests/` | Vitest のテストとブラウザの起動・操作確認（`tests/browser/startup.mjs`） | `vitest.config.js:6`、`package.json:14` |
| `vite.config.js` | Vite のビルド設定（相対パス出力と sourcemap） | `vite.config.js:1-8` |
| `Dockerfile`、`compose.yaml`、`compose.tailscale.yaml` | 開発環境 | `compose.yaml:1-27` |
| `.github/` | CI 定義、issue / PR テンプレート | `.github/workflows/ci-gate.yml:1` |
| `docs/` | ドキュメント | 後述 |

`dist/` は Vite のビルド成果物で、追跡しない（根拠: `package.json:11`、`vite.config.js:5-7`、`.gitignore:9`）。

## `js/` の責務

| パス | 責務 | 根拠 |
|---|---|---|
| `js/model/` | SSOT・表示・派生の3層を持つ `ObjectModel` と、その更新・通知 | `js/model/objectModel.ts:152-160` |
| `js/structure/` | 直方体の頂点・辺・面の初期構造の生成 | `js/structure/structureModel.ts:95-164` |
| `js/geometry/` | 構造 ID の解析・正規化、ID から座標への解決、辺上の点の吸着・長さの表示・寸法の検証、`BigInt` 厳密有理数・平面演算 | `js/geometry/snapPointId.ts:9-34`、`js/geometry/GeometryResolver.ts:7`、`js/geometry/measurement.ts:18-55`、`js/geometry/rational.ts:6-177` |
| `js/cutter/`、`js/Cutter.ts` | 切断計算、CSG、切断線の描画、切断結果のモデル反映 | `js/cutter/CutService.ts:39-78` |
| `js/Cube.ts` | モデルから Three.js の表示物を同期する View | `js/Cube.ts:151-187` |
| `js/SelectionManager.ts` | 切断点の選択とマーカー・分割ラベル | `js/SelectionManager.ts:64-118` |
| `js/net/` | 展開計画（`NetPlan`）の生成 | `js/net/NetManager.ts:126-209` |
| `js/animation/` | アニメーション仕様の型・検証・再生 | `js/animation/AnimationPlayer.ts:39` |
| `js/presets/` | 標準プリセットとユーザープリセットの状態生成 | `js/presets/PresetManager.ts:10`、`js/presets/userPresetState.ts:12` |
| `js/storage/` | ユーザープリセットの保存先 | `js/storage/storageAdapter.ts:3-20` |
| `js/education/` | 解説文の生成と学習問題データ | `js/education/explanationGenerator.ts:98`、`js/education/problemBank.ts:3` |
| `js/interaction/` | タップの識別と画面座標での選択候補の判定 | `js/interaction/touchPicking.ts:1-64` |
| `js/ui/` | React の UI | `js/ui/reactApp.ts:151-168` |
| `js/UIManager.ts` | React 以外の DOM 操作（通知、選択数、表示状態） | `js/UIManager.ts:548-579` |

## `docs/` の構成

| パス | 位置づけ |
|---|---|
| `docs/L0_concept/` | コンセプトと設計ポリシー。人間が管理する |
| `docs/L1_project/`、`docs/L2_development/`、`docs/L3_implementation/` | 実装から投影した現行ドキュメント |
| `docs/.ai/repo.profile.json` | パス・コマンド・生成物の機械可読インベントリ |
| `docs/L0_philosophy/` | 最優先と宣言された思想文書（根拠: `docs/L0_philosophy/phylosophy.md:120`） |
| `docs/L1_specification/` | モデル・UI・アニメーションの設計仕様。現在の実装と異なる箇所がある |
| `docs/L2_implementation/` | 過去の変更ごとの実装記録 |
| `docs/draft/` | 教育方針の草案（根拠: `docs/draft/education/README.md:3`） |
| `docs/legacy/` | 旧仕様・移行記録 |

設計仕様と実装の差は `docs/L3_implementation/specification_summary.md` にまとめる。
