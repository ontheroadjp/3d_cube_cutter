# テスト

Status: Active
Summary: テストの構成・実行方法と、実行時に注意すべき前提。

## 実行方法

```sh
npm test
```

ビルドしてから Vitest を1回実行する（根拠: `package.json:13`）。Compose の環境では `docker compose exec app npm test` を使う（根拠: `README.md:36`）。

**ビルドが先に必要な理由**: 多くのテストは `dist/` の成果物を読み込む（例: `tests/Cutter.test.js:31-36`）。一部は TypeScript のソースを直接読み込む（例: `tests/geometry_validation.test.js:3-8`、`tests/unit/animation_spec.test.js:2-4`）。Vitest だけを単独で動かすと、前者は古い成果物を検証するおそれがある。

## 構成

- 環境は jsdom、対象は `tests/**/*.test.js`（根拠: `vitest.config.js:4-7`）。
- `tests/unit/`: モジュール単位のテスト。
- `tests/Cutter.test.js`: 切断・反転・プリセット復元を通しで確認する。
- `tests/geometry_validation.test.js`: 切断後の多面体が閉じていて向きが揃っているかを `GeometryValidator` で確認する。構造を正とする方針のため、見た目ではなく構造の整合を検査する（根拠: `tests/geometry_validation.test.js:48-63`、`scripts/GeometryValidator.ts:16`）。

## 無効化されているテスト

`it.skip` により次の動作は自動検証されていない。

- 中点を通る六角形の切断と、既存の面に一致する切断（根拠: `tests/geometry_validation.test.js:65`、`tests/geometry_validation.test.js:117`）
- React の起動と設定用ヘルパー（根拠: `tests/unit/react_app.test.js:27-50`）

## カバレッジと型チェック

- カバレッジの設定・しきい値はない（根拠: `vitest.config.js:3-8`）。
- テストは型チェックの対象外である（根拠: `tsconfig.json:18-22`）。
- テストは npm の依存を使い、ブラウザの import map は使わない。版の違いは `docs/L3_implementation/specification_summary.md` の「実行時依存の二重構成」を参照する。
