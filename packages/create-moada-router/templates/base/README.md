# {{name}}

[MoadaRouter](https://github.com/Hal-93/moada-router) で作ったアプリです。

## 開発

```bash
{{run}} dev
```

http://localhost:3000 を開きます。`app/` 以下のファイルを保存すると、ブラウザが自動で読み込み直します。

<!-- server -->
## 本番

```bash
{{run}} build
{{run}} start
```

`moada start` は 1 つの実行ファイルで動き、Node.js は要りません。
<!-- /server -->
<!-- workers -->
## Cloudflare Workers に公開する

```bash
{{run}} preview   # Workers のランタイムで手元で動かす（http://localhost:8787）
{{run}} deploy    # Cloudflare に公開する
```

初めてのときは `npx wrangler login` で Cloudflare にログインします。設定は `wrangler.jsonc` にあります。独自ドメインで公開するには、`routes` に `{ "pattern": "app.example.com", "custom_domain": true }` を足します。

- 環境変数は `wrangler.jsonc` の `vars`、秘密の値は `npx wrangler secret put 名前` で設定し、`process.env` から読めます
- モジュールの変数に置いたデータ（サンプルの一覧など）は、リクエストごとに消えたり食い違ったりします。残したいデータは KV や D1 に置いてください

Rust のサーバーで動かすこともできます（`{{run}} build` → `{{run}} start`）。
<!-- /workers -->

## 構成

```
app/
├── root.tsx          すべてのページを包むレイアウト
├── app.css           サイト全体の CSS
└── routes/
    ├── _index.tsx    /
    └── about.tsx     /about
public/               そのまま配信するファイル
```

詳しい使い方は MoadaRouter のドキュメントを見てください。
