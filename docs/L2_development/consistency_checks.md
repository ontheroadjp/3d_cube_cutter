# 整合性確認

Status: Active
Summary: コード・設定・ドキュメントの整合を確認する観点と手順。

## コードの確認

型チェックとテストを実行する。CI では実行されないため、変更ごとに手元で行う。コマンドは `docs/L2_development/operation_model.md` と `docs/L2_development/test.md` を参照する。

## 変更時に合わせて確認する箇所

| 変更対象 | 確認する箇所 | 理由 |
|---|---|---|
| `package.json` の three / react / three-bvh-csg | `index.html:286-298` と `lib/three/` | ブラウザは npm の依存を使わず、import map の版を使う |
| `globalThis.__engine` の API | `main.ts:361-400`、`js/ui/reactApp.ts:19-63`、`js/ui/side_panel.ts:6-51` | 型定義が2か所に重複し、実体は `main.ts` にある |
| `DisplayState` の項目 | `js/types.ts:20-31`、`js/model/objectModelManager.ts:37-48`、`js/UIManager.ts:141-152`、`js/Cube.ts:270-279` | 既定値が2か所にあり、再同期の判定にも一部の項目を使う |
| 切断計算 | `js/cutter/CutComputation.ts` と `js/Cutter.ts` | 交点計算が両方に実装されている |
| 配信するファイルの追加 | `compose.yaml:28-32` | nginx には個別にマウントしたものだけが見える |

## ドキュメントの確認

```sh
python3 scripts/validate_docs.py
python3 scripts/generate_docs_index.py
```

- `validate_docs.py` は、`docs/` 配下の Markdown について `Status:` / `Summary:` の有無、リンク切れ、`Replaced-by:` の参照先を検査する（根拠: `scripts/validate_docs.py:121-141`）。
- `generate_docs_index.py` は一覧 `docs/DOCS_INDEX.md` を生成する。生成物なので追跡しない（根拠: `scripts/generate_docs_index.py:8`、`.gitignore:2`）。

`docs/legacy/` などの既存文書には検査に通らないものがある。新しい指摘が増えていないかを見る。

L1〜L3 の記述は実装からの投影である。食い違いを見つけたら実装を正としてドキュメントを直す。
