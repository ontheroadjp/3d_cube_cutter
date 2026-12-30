# 整合性確認

Status: Active
Summary: コード・設定・ドキュメントの整合を確認する観点と手順。

## コードの確認

型チェック・ビルド・外部 JS 遮断下のブラウザ起動・テストを PR ごとに CI で実行する（`docs/L2_development/cicd.md`）。手元での確認手順は `docs/L2_development/operation_model.md` と `docs/L2_development/test.md` を参照する。

## 変更時に合わせて確認する箇所

| 変更対象 | 確認する箇所 | 理由 |
|---|---|---|
| `globalThis.__engine` の API | 型 `js/engineApi.ts:31-83`、実装 `main.ts:122-166`、`tests/unit/react_app.test.js` と `tests/unit/side_panel.test.js` のモック | 型の不一致は型チェックが検出するが、テストは型チェックの対象外である |
| `DisplayState` の項目 | `js/types.ts:20-31`、`js/model/objectModelManager.ts:37-48`、`js/UIManager.ts:13-24`、`js/Cube.ts:292-307` | 既定値が2か所にあり、再同期の判定にも一部の項目を使う |
| 切断計算 | `js/cutter/CutComputation.ts` と `js/Cutter.ts` | 交点計算が両方に実装されている |
| 静的アセットの追加 | `compose.yaml:5-10` と `dist/` | リポジトリ内の素材は個別マウント不要。Vite が素材を参照し、nginx が配信する `dist/` に出力することを確認する |

## ドキュメントの確認

```sh
python3 scripts/validate_docs.py
python3 scripts/generate_docs_index.py
```

- `validate_docs.py` は、`docs/` 配下の Markdown について `Status:` / `Summary:` の有無、リンク切れ、`Replaced-by:` の参照先を検査する（根拠: `scripts/validate_docs.py:123-143`）。指摘が0件であることを確認する。ヘッダーのない L0 文書 `docs/L0_philosophy/phylosophy.md` だけは、ヘッダーの検査を免除する（根拠: `scripts/validate_docs.py:12-13`）。
- `generate_docs_index.py` は一覧 `docs/DOCS_INDEX.md` を生成する。生成物なので追跡しない（根拠: `scripts/generate_docs_index.py:8`、`.gitignore:2`）。

L1〜L3 の記述は実装からの投影である。食い違いを見つけたら実装を正としてドキュメントを直す。
