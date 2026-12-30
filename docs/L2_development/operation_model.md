# 開発・運用手順

Status: Active
Summary: ローカル起動・ビルド・型チェックの手順と、その構成になっている理由。

CI で実行するコマンドは `.github/workflows/ci-gate.yml` を正本とし（`docs/L2_development/cicd.md`）、ローカル開発環境は `package.json` と Compose 定義を根拠とする。

## Docker Compose で起動する

```sh
docker compose up -d --build
```

`http://127.0.0.1:18080` を開く（根拠: `compose.yaml:21-22`）。2つのサービスで構成する。

- `app`: リポジトリ全体を読み取り専用で `/app/src` にマウントする。`.git` や `.env` も読み取れる。ここで `npm run build -- --watch --outDir /app/dist --emptyOutDir` を実行し、Git がファイルを置換した後も新しいソースから再ビルドする（根拠: `compose.yaml:5-10`）。
- `web`: nginx が `dist` volume のみを公開ルートとして配信する。`dist/index.html` ができるまで待つよう、`app` の healthcheck に依存させている（根拠: `compose.yaml:11-24`）。

ソースを保存すると再ビルドされるが、ブラウザへの自動反映はない。再読み込みが必要である（根拠: `README.md:23-24`）。
ホストに `node_modules` や `dist` は不要。依存定義を変更したら `--build` でイメージを作り直す（根拠: `Dockerfile:2-4`、`compose.yaml:5-10`）。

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

JavaScript ライブラリ（Three.js・three-bvh-csg・three-mesh-bvh・React・React DOM）はすべて Vite で `dist/` へバンドルするため、JS CDN への接続なしでアプリを起動できる（根拠: `index.html:281`、`tests/browser/startup.mjs:122-134`）。Bootstrap CSS・Bootstrap Icons・Google Fonts は `<link>` で CDN から読み込む（根拠: `index.html:7-11`）。

## デバッグ出力

`localStorage` または `sessionStorage` の `DEBUG` を `'true'` にするとデバッグ表示が有効になる（根拠: `js/app/DebugLogger.ts:18-26`）。
