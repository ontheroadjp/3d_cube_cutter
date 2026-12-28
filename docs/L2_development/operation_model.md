# 開発・運用手順

Status: Active
Summary: ローカル起動・ビルド・型チェックの手順と、その構成になっている理由。

CI にはビルドやテストの手順がないため（`docs/L2_development/cicd.md`）、本書は `package.json` と Compose 定義を根拠とする。

## Docker Compose で起動する

```sh
docker compose up -d --build
```

`http://127.0.0.1:18080` を開く（根拠: `compose.yaml:26-27`）。2つのサービスで構成する。

- `app`: `tsc` を watch モードで動かし、成果物を `dist` volume に書く（根拠: `Dockerfile:5`、`compose.yaml:15`）。
- `web`: nginx が `index.html`・`lib/`・背景画像・`dist` volume を配信する。`dist/main.js` ができるまで待つよう、`app` の healthcheck に依存させている（根拠: `compose.yaml:16-32`）。

ソースを保存すると再ビルドされるが、ブラウザへの自動反映はない。再読み込みが必要である（根拠: `README.md:23-24`）。
npm 依存はイメージ作成時に入れるため、`package.json` や `package-lock.json` を変えたときは `--build` で作り直す（根拠: `Dockerfile:3-4`）。

停止は `docker compose down` で行う。

### Tailscale への公開

`.env` に `COMPOSE_FILE` と `TAILSCALE_IP` を設定すると、`compose.tailscale.yaml` が重ねられ、Tailscale の IPv4 アドレスでも待ち受ける。`TAILSCALE_IP` が未設定なら起動に失敗する（根拠: `compose.tailscale.yaml:1-4`、`README.md:26-32`）。

## ホストでビルドする

```sh
npm install
npm run build
npm run typecheck
```

- `build` は `tsconfig.build.json` を使い `dist/` に出力する（根拠: `package.json:12`、`tsconfig.build.json:5`）。
- `typecheck` は出力せずに型だけを確認する（根拠: `package.json:14`）。
- lint / format 用のスクリプトは定義されていない（根拠: `package.json:11-15`）。

ホストのビルドには画面を配信する機能がない。画面の確認には Compose の `web` を使う。

## 外部接続

画面の表示には CDN への接続が必要である。Bootstrap、アイコン、フォント、React、three-bvh-csg を CDN から読み込むため、オフラインでは動作しない（根拠: `index.html:7-11`、`index.html:284-296`）。

## デバッグ出力

`localStorage` または `sessionStorage` の `DEBUG` を `'true'` にするとデバッグ表示が有効になる（根拠: `main.ts:30-38`）。
