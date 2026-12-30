# CI/CD

Status: Active
Summary: GitHub Actions の構成と、CI が保証する範囲。

## 構成

CI 定義は `.github/workflows/ci-gate.yml` のみで、pull request ごとに次のジョブを Node.js 24 で実行する（根拠: `.github/workflows/ci-gate.yml:1-71`）。

| ジョブ | 実行内容 | 根拠 |
|---|---|---|
| `typecheck` | `npm ci --no-audit --no-fund` の後に `npm run typecheck` を実行する | `.github/workflows/ci-gate.yml:6-20` |
| `build` | `npm ci --no-audit --no-fund` の後に `npm run build` と `npm run test:browser`（外部 JS 遮断下の起動確認と、その後のタッチ・マウス操作、展開図の開閉、プリセット適用後の断面の見え方、学習モードの確認）を実行する | `.github/workflows/ci-gate.yml:22-37` |
| `test` | `npm ci --no-audit --no-fund` の後に `npm test` を実行する | `.github/workflows/ci-gate.yml:39-53` |
| `ci-gate` | `toJSON(needs)` を検証し、`typecheck`・`build`・`test` がすべて存在して `success` であり、かつ `needs` に登録された全ジョブが `success` のときだけ通過する（未登録・失敗・キャンセル・スキップはいずれも不合格） | `.github/workflows/ci-gate.yml:56-71` |

ワークフロー全体の `permissions` は空とし、チェックアウトを行うジョブだけに `contents: read` と `persist-credentials: false` を設定している（根拠: `.github/workflows/ci-gate.yml:3`、`.github/workflows/ci-gate.yml:9-14`）。

## CI が保証する範囲

`ci-gate` が成功することで、型チェック・Vite ビルド・外部 JS を遮断したブラウザ起動・Vitest テストのすべてが通過していることを保証する。

ジョブを追加する場合は、同じファイルに定義し、その ID を `ci-gate` の `needs` に登録する（根拠: `.github/workflows/ci-gate.yml:55-57`）。

## デプロイ

デプロイ用のワークフローは定義されていない。
