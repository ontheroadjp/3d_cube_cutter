# CI/CD

Status: Active
Summary: GitHub Actions の構成と、CI が保証する範囲。

## 構成

CI 定義は `.github/workflows/ci-gate.yml` のみで、pull request ごとに `ci-gate` ジョブを実行する（根拠: `.github/workflows/ci-gate.yml:1-10`）。

`ci-gate` は、`needs` に登録した他ジョブの結果を集約するためのジョブである。登録ジョブの結果が空、または1つ以上が成功し残りも成功かスキップであれば通過する（根拠: `.github/workflows/ci-gate.yml:15-22`）。PR 用のジョブをすべてここに登録する前提で書かれている（根拠: `.github/workflows/ci-gate.yml:6`）。

## CI が保証する範囲

`needs` はコメントアウトされ、登録されたジョブがない（根拠: `.github/workflows/ci-gate.yml:8`）。結果は常に空配列となり通過する。
**CI の成功は、ビルド・型チェック・テストの成功を意味しない。** これらは `docs/L2_development/operation_model.md` と `docs/L2_development/test.md` の手順で手元で確認する。

ジョブを追加する場合は、同じファイルに定義し、その ID を `ci-gate` の `needs` に登録する（根拠: `.github/workflows/ci-gate.yml:6-8`）。

## デプロイ

デプロイ用のワークフローは定義されていない。
