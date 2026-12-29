# 開発・運用手順

Status: Active
Summary: ローカル起動・ビルド・型チェックの手順と、その構成になっている理由。

CI で実行するコマンドは `.github/workflows/ci-gate.yml` を正本とし（`docs/L2_development/cicd.md`）、ローカル開発環境は `package.json` と Compose 定義を根拠とする。

## Docker Compose で起動する

```sh
docker compose up -d --build
```

`http://127.0.0.1:18080` を開く（根拠: `compose.yaml:26-27`）。2つのサービスで構成する。

- `app`: `npm run build -- --watch`（`vite build --watch`）を動かし、バンドル済みの `index.html` とアセット一式を `dist` volume に書く（根拠: `Dockerfile:5`、`package.json:11`、`compose.yaml:15`）。
- `web`: nginx が `dist` volume のみを公開ルートとして配信する。`dist/index.html` ができるまで待つよう、`app` の healthcheck に依存させている（根拠: `compose.yaml:16-29`）。

ソースを保存すると再ビルドされるが、ブラウザへの自動反映はない。再読み込みが必要である（根拠: `README.md:23-24`）。
npm 依存はイメージ作成時に入れるため、`package.json` や `package-lock.json` を変えたときは `--build` で作り直す（根拠: `Dockerfile:3-4`）。

停止は `docker compose down` で行う。

### Tailscale への公開

`.env` に `COMPOSE_FILE` と `TAILSCALE_IP` を設定すると、`compose.tailscale.yaml` が重ねられ、Tailscale の IPv4 アドレスでも待ち受ける。`TAILSCALE_IP` が未設定なら起動に失敗する（根拠: `compose.tailscale.yaml:1-4`、`README.md:26-32`）。

## ホストでビルド・起動する

```sh
npm install
npm run dev
npm run build
npm run preview
npm run typecheck
```

- `dev` は Vite の開発サーバーを起動する（根拠: `package.json:10`）。
- `build` は Vite で `dist/` に本番バンドルと sourcemap を出力する（根拠: `package.json:11`、`vite.config.js:1-8`）。
- `preview` は `dist/` のビルド成果物をローカル配信する（根拠: `package.json:12`）。
- `typecheck` は出力せずに型だけを確認する（根拠: `package.json:15`）。
- lint / format 用のスクリプトは定義されていない（根拠: `package.json:9-16`）。

## 外部接続

JavaScript ライブラリ（Three.js・three-bvh-csg・three-mesh-bvh・React・React DOM）はすべて Vite で `dist/` へバンドルするため、JS CDN への接続なしでアプリを起動できる（根拠: `index.html:283`、`tests/browser/startup.mjs:115-126`）。Bootstrap CSS・Bootstrap Icons・Google Fonts は `<link>` で CDN から読み込む（根拠: `index.html:7-11`）。

## デバッグ出力

`localStorage` または `sessionStorage` の `DEBUG` を `'true'` にするとデバッグ表示が有効になる（根拠: `main.ts:30-38`）。
