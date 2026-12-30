# プロジェクト概要

Status: Active
Summary: 目的・技術スタック・主要機能と、その提供状態の一覧。

## 目的

中学受験算数の「立体の切断」を、ブラウザ上で動かして理解するための学習支援アプリ（根拠: `package.json:4`、`README.ja.md:3`）。設計理由は `docs/L0_concept/concept.md` を参照する。

## 構成

サーバー側の処理や DB サーバーを持たない静的な Web アプリである。`index.html` が `/main.ts` をエントリとして読み込み、Vite が依存ライブラリを含めて `dist/` へバンドルする（根拠: `index.html:281`、`package.json:11`、`vite.config.js:1-8`）。
ユーザープリセットはブラウザの IndexedDB に保存するため、データは端末のブラウザ内に留まる（根拠: `js/storage/storageAdapter.ts:16-43`）。

## 技術スタック

| 領域 | 採用技術 | 根拠 |
|---|---|---|
| 言語 | TypeScript（ES2020 / ES module） | `tsconfig.json:3-5` |
| バンドラ | Vite | `package.json:10-12`、`vite.config.js:1-8` |
| 3D 描画 | Three.js | `main.ts:1`、`package.json:42` |
| 立体演算（CSG） | three-bvh-csg | `js/cutter/CutCSG.ts:2`、`package.json:43` |
| UI | React（JSX を使わず `createElement`）、Bootstrap CSS | `js/ui/reactApp.ts:1-2`、`index.html:7` |
| テスト | Vitest + jsdom、playwright-core（起動・タッチ・マウス操作・展開図の開閉・プリセットの断面の見え方） | `vitest.config.js:4-7`、`tests/browser/startup.mjs:5-8` |
| パッケージ管理 | npm | `package-lock.json`、`Dockerfile:4` |
| 開発環境 | Docker Compose（Node.js 24 + nginx） | `Dockerfile:1`、`compose.yaml:16-17` |

ブラウザ向けビルド（Vite）とテスト（Vitest）は、どちらも `package-lock.json` から同一バージョンの依存を解決する。詳細は `docs/L3_implementation/specification_summary.md` の「実行時依存とビルド構成」を参照する。

## 主要機能

| 機能 | 内容 | 根拠 |
|---|---|---|
| 切断 | 頂点または辺上の点を3つ選ぶと自動で切断する | `js/interaction/PointerInput.ts:73-100` |
| 切断の反転 | 残す側と取り除く側を入れ替える | `js/app/SceneController.ts:89-95` |
| 標準プリセット | 三角形・四角形・多角形の代表的な切断を再現する | `js/presets/presetData.ts:3-59` |
| ユーザープリセット | 寸法・頂点名・切断・表示の状態を保存・適用・編集・削除する | `js/presets/PresetController.ts:64-147` |
| 寸法の変更 | 幅・高さ・奥行きを指定して立体を作り直す | `js/app/SceneController.ts:135-160`、`js/ui/side_panel.ts:960-1008` |
| 展開図 | 選んだ基準面から面を開閉する。自動再生とステップ再生がある | `js/net/NetController.ts:71-112`、`js/net/NetController.ts:173-272` |
| 解説文 | 切断点と切断面の形を、表示中の頂点名を使った文章で示す | `js/education/explanationGenerator.ts:98-128`、`js/cutter/CutService.ts:80-94` |
| 表示設定 | ラベル、透明度、切断面、面の色などを切り替える | `js/ui/side_panel.ts:717-869` |

次の機能は、コードがあっても画面から利用できない、または効果がない。

- **学習モード**: 段階的な解説の処理は `js/learning/LearningController.ts:63-285` にあるが、パネルの表示は「準備中」のみである（根拠: `js/ui/side_panel.ts:685-693`）。問題データ `js/education/problemBank.ts` を読み込むモジュールもない。
