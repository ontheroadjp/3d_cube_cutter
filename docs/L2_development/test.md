# テスト

Status: Active
Summary: テストの構成・実行方法と、実行時に注意すべき前提。

## 実行方法

```sh
npm test
npm run build && npm run test:browser
```

- `npm test`: Vitest を1回実行する（根拠: `package.json:13`）。Compose の環境では `docker compose exec app npm test` を使う（根拠: `README.md:36`）。テストは `js/` 配下の TypeScript ソースを直接読み込むため、事前の `dist/` ビルドは不要である（例: `tests/Cutter.test.js:31-37`、`tests/geometry_validation.test.js:3-8`）。
- `npm run test:browser`: `dist/` をローカル HTTP で配信し、`playwright-core` で Chrome を起動して外部 JS 要求を遮断した状態で `<canvas>` と React パネルの描画・未処理エラーなしを確認する（根拠: `package.json:14`、`tests/browser/startup.mjs:70-160`）。事前に `npm run build` が必要であり、CI の `build` ジョブでも実行する（根拠: `.github/workflows/ci-gate.yml:36-37`）。

## 構成

- 単体・統合テストの環境は jsdom、対象は `tests/**/*.test.js`（根拠: `vitest.config.js:4-7`）。
- `tests/unit/`: モジュール単位のテスト。
- `tests/unit/app_engine.test.js`: `WebGLRenderer` と canvas の 2D コンテキストだけを差し替えて `main.ts` を起動し、`globalThis.__engine` と画面のボタンから操作する。プリセット、切断と反転、寸法と頂点名、展開と折り畳み、ステップ再生、表示設定の動作をモジュールの分け方に依存せずに確認する。学習モードは、`problemBank.ts` の全問題を学習パネルのボタンだけで完了できることを確認する。
- `tests/unit/cut_measurement.test.js`: 体積・割合・断面積・形の名前を、立方体と直方体の既知の値と照合する。
- `tests/Cutter.test.js`: 切断・反転・プリセット再計算・断面の外向き法線を通しで確認する。
- `tests/geometry_validation.test.js`: 切断後の多面体が閉じていて向きが揃っているかを `GeometryValidator` で確認し、既存面に一致する共面切断の拒否も検証する。構造を正とする方針のため、見た目ではなく構造の整合を検査する（根拠: `tests/geometry_validation.test.js:48-128`、`scripts/GeometryValidator.ts:16`）。
- `tests/exhaustive_cut.test.js`: 8 cm 立方体の頂点と辺上の 1 cm 刻みの点（計 92 点）から選ぶ全 3 点組合せについて、独立した整数オラクルとトポロジ・既約分数・断面頂点数・解説文の整合を検証する。異なる切断平面ごとに、形の名前が頂点数と合うことと、両側を別々に計測した体積が一致することも検証する（根拠: `tests/exhaustive_cut.test.js:190`、`tests/exhaustive_cut.test.js:353`）。
- `tests/browser/startup.mjs` はビルド成果物の起動確認後に `tests/browser/touch-selection.mjs` を実行する。390×664 の画面でタッチによる切断・基準面選択、ドラッグ・ピンチ・回転時の誤選択防止、マウスのホバーと選択精度、辺の 1:2・2:1 の点の選択を確認する。1280×800 の画面では、寸法変更、不正な寸法での状態維持、頂点名の変更、IndexedDB に保存したプリセットの復元を確認する。
- `tests/browser/net-fold-transition.mjs` も続けて実行する。展開図の開閉中に選んだプリセット・寸法・リセットのうち、最後の操作の結果が閉じた後に残ることを確認する。
- 次に `tests/browser/preset-camera.mjs` を実行する。半透明をオフにした状態で全標準プリセットを適用し、カメラの移動後に断面が隠れていないことを、断面表示の有無による画素の変化で確認する。
- 次に `tests/browser/learning-mode.mjs` を実行する。学習問題を1問最後まで進め、解説と計測のカードの配置、スマートフォン幅でのスクロール、標準プリセットの形の名前を確認する。
- 最後に `tests/browser/display-settings.mjs` を実行する。設定パネルのラベルクリック、展開図の自動再生・ステップ再生中の設定反映と姿勢維持、正三角形プリセットでの切断点表示切替、学習モードの点ラベル制御、ポップアップ時の計算済み切断点ホバーによる分割長表示を確認する。カメラの静止待ちは、`applyPreset` が `focusOnFace` より先に時間指定の `moveHome` を走らせるため、`getNetStepInfo().isPlaying` が `false` になってから非共面4頂点の丸めない投影座標（`projectSnapPointToClient`）が連続フレームで完全一致するまで待つ。

## カバレッジと型チェック

- カバレッジの設定・しきい値はない（根拠: `vitest.config.js:3-8`）。
- テストは型チェックの対象外である（根拠: `tsconfig.json:18-21`）。
- テストとブラウザ向けビルドはどちらも `package-lock.json` から同一バージョンの依存を解決する（根拠: `docs/L3_implementation/specification_summary.md` の「実行時依存とビルド構成」）。
