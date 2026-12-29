# テスト

Status: Active
Summary: テストの構成・実行方法と、実行時に注意すべき前提。

## 実行方法

```sh
npm test
npm run build && npm run test:browser
```

- `npm test`: Vitest を1回実行する（根拠: `package.json:13`）。Compose の環境では `docker compose exec app npm test` を使う（根拠: `README.md:36`）。テストは `js/` 配下の TypeScript ソースを直接読み込むため、事前の `dist/` ビルドは不要である（例: `tests/Cutter.test.js:31-36`、`tests/geometry_validation.test.js:3-8`）。
- `npm run test:browser`: `dist/` をローカル HTTP で配信し、`playwright-core` で Chrome を起動して外部 JS 要求を遮断した状態で `<canvas>` と React パネルの描画・未処理エラーなしを確認する（根拠: `package.json:14`、`tests/browser/startup.mjs:69-145`）。事前に `npm run build` が必要であり、CI の `build` ジョブでも実行する（根拠: `.github/workflows/ci-gate.yml:36-37`）。

## 構成

- 単体・統合テストの環境は jsdom、対象は `tests/**/*.test.js`（根拠: `vitest.config.js:4-7`）。
- `tests/unit/`: モジュール単位のテスト。
- `tests/Cutter.test.js`: 切断・反転・プリセット再計算を通しで確認する。
- `tests/geometry_validation.test.js`: 切断後の多面体が閉じていて向きが揃っているかを `GeometryValidator` で確認し、既存面に一致する共面切断の拒否も検証する。構造を正とする方針のため、見た目ではなく構造の整合を検査する（根拠: `tests/geometry_validation.test.js:48-130`、`scripts/GeometryValidator.ts:16`）。
- `tests/exhaustive_cut.test.js`: 8 cm 立方体で UI 選択可能な 92 点から選ぶ全 3 点組合せについて、独立した整数オラクルとトポロジ・既約分数・断面頂点数・解説文の整合を検証する。
- `tests/browser/startup.mjs` はビルド成果物の起動確認後に `tests/browser/touch-selection.mjs` を実行する。390×664 の画面でタッチによる切断・基準面選択、ドラッグ・ピンチ・回転時の誤選択防止、マウスのホバーと選択精度を確認する。

## 無効化されているテスト

`it.skip` により次の動作は自動検証されていない。

- React の起動と設定用ヘルパー（根拠: `tests/unit/react_app.test.js:27-50`）

## カバレッジと型チェック

- カバレッジの設定・しきい値はない（根拠: `vitest.config.js:3-8`）。
- テストは型チェックの対象外である（根拠: `tsconfig.json:18-21`）。
- テストとブラウザ向けビルドはどちらも `package-lock.json` から同一バージョンの依存を解決する（根拠: `docs/L3_implementation/specification_summary.md` の「実行時依存とビルド構成」）。
