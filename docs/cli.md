# CLI と設定

```
moada dev     [dir] [--host 127.0.0.1] [--port 3000] [--workers N]
moada build   [dir]
moada start   [dir] [--host 127.0.0.1] [--port 3000] [--workers N]
moada typegen [dir]
```

`dir` はアプリのフォルダ（`app/` があるところ）です。省略すると今のフォルダを使います。

| オプション | 説明 |
| --- | --- |
| `--host` | 待ち受けるアドレス。既定は `127.0.0.1`（このマシンからだけ）。Docker やサーバーで外から受けるなら `0.0.0.0` |
| `--port` | ポート。省略すると環境変数 `PORT`、それもなければ `3000` |
| `--workers` | JS ワーカーの数（下の「ワーカー数」） |

## `moada dev`

ビルドしてから開発サーバーを起動し、`app/` と `public/` を監視します。

- ファイルが変わると作り直し、開いているブラウザを自動で読み込み直します（HMR ではありません）
- ビルドに失敗したときは、前の版のまま動き続けます。エラーはターミナルに出ます
- ルートの型（`.moada/types/`）も作り直します

## `moada build`

本番用の成果物を `build/` に出力します。

```
build/
├── server.js             サーバーで実行するバンドル
├── manifest.json         ルートの一覧とアセットの URL
└── client/
    ├── assets/           ハッシュ付きの JS と CSS
    └── ...               public/ のコピー
```

esbuild でバンドルします。esbuild はアプリの `node_modules` か、その上のフォルダから探します。

`--target workers` を付けると、Cloudflare Workers 用の `build/worker.js` と、アセットをキャッシュさせる `build/client/_headers` も作ります（[Cloudflare Workers で動かす](#cloudflare-workers-で動かす)）。

## `moada start`

`build/` をそのまま配信します。`build/` があればよく、アプリのソースや `node_modules` は要りません（Node.js も要りません）。

- `/assets/*` には 1 年間の `Cache-Control: immutable` を付けます。それ以外の静的ファイルは 1 時間です
- 既定では `127.0.0.1` でだけ待ち受けます。外から受けるときは `--host 0.0.0.0` を付けます
- 本番では、loader や action で起きた想定外のエラーの中身をブラウザに送りません。ErrorBoundary には `Unexpected Server Error` が渡り、元のエラーはサーバーのログに出ます（React Router v7 と同じ）。`moada dev` では中身をそのまま表示します

## `moada typegen`

ルートの型だけを `.moada/types/` に作ります。CI で `tsc` を走らせる前などに使います。

```bash
moada typegen && npx tsc --noEmit
```

## ワーカー数

`--workers` は、React を描画する V8 isolate の数です。各ワーカーが 1 つの OS スレッドを持ち、1 つのワーカーは最大 128 件のリクエストを同時に扱います（`fetch` や遅い loader を待つ間に別のリクエストを進めます）。

既定値は、macOS では高性能コアの数、それ以外では CPU の数です。Apple Silicon では高効率コアで JavaScript を動かすと遅いため、高性能コアの数を超えて増やすとかえって遅くなることがあります。

## 止まらない JS とメモリの上限

loader の無限ループや巨大なデータで、ワーカーが応答しなくなったりプロセスが落ちたりしないようにしています。

- 1 回の JS の実行が `MOADA_JS_TIMEOUT_MS`（既定 5 秒）を超えると打ち切ります。`await` で待っている時間は数えません
- ワーカーの JS のメモリが `MOADA_MAX_HEAP_MB`（既定 512MB）に近づくと打ち切ります
- 打ち切ったワーカーは作り直します。そのワーカーで処理中だったリクエストは 500 になり、ほかのワーカーと以後のリクエストには影響しません。理由はサーバーのログに出ます
- ワーカーごとのモジュールの状態（トップレベル変数）は作り直すと消えます

## 環境変数

| 変数 | 説明 |
| --- | --- |
| `PORT` | `--port` を省略したときのポート |
| `MOADA_JS_TIMEOUT_MS` | JS が一度に処理を返さずに走り続けてよい時間。超えたら打ち切る。既定は `5000` |
| `MOADA_MAX_HEAP_MB` | ワーカー 1 個あたりの JS のメモリの上限。既定は `512` |
| `MOADA_HTTP_THREADS` | HTTP を処理する tokio のスレッド数。既定は `ワーカー数 / 2`（1〜8） |
| `MOADA_V8_FLAGS` | V8 に渡すフラグ。例：`--prof --logfile=v8.log --no-logfile-per-isolate` |

## アプリの環境変数（`process.env`）

サーバーで動くコード（loader、action など）から `process.env` で環境変数を読めます。アプリのフォルダに `.env` があれば、それも読み込みます（同じ名前ならプロセスの環境変数が優先）。書き方は [データの読み書き](data.md#環境変数) を見てください。

## デプロイ

1. ビルド用のマシンで `moada build` を実行します
2. `moada` のバイナリと `build/` を本番のマシンに置きます
3. `moada start . --host 0.0.0.0 --port 8080` を systemd などで常駐させます。TLS や圧縮は nginx や Caddy などのリバースプロキシに任せます

`moada` は 1 つの実行ファイルで、V8 も中に含まれています。

## Cloudflare Workers で動かす

`moada` のバイナリを置けない、JavaScript しか動かない環境（Cloudflare Workers）でも、同じアプリを動かせます。

`npx create-moada-router my-app --deploy workers` で作ると、ここにある設定とスクリプト（`npm run preview`、`npm run deploy`）がはじめから入っています。既存のアプリには次のように足します。

```sh
npm install -D wrangler
moada build --target workers
npx wrangler deploy
```

`wrangler.jsonc` の例です。

```jsonc
{
  "name": "my-app",
  "main": "build/worker.js",
  "compatibility_date": "2026-12-01",
  "compatibility_flags": ["nodejs_compat"],
  "assets": { "directory": "build/client", "binding": "ASSETS" }
}
```

- `build/client`（JS、CSS、`public/`）は Workers Static Assets がそのまま返し、それ以外のリクエストを `build/worker.js` が処理します
- ルートの照合、loader / action、ストリーミング SSR、エラーの扱い（本番ではエラーの中身を送らない）は `moada start` と同じです
- wrangler の `vars` と secrets は `process.env` からも読めます。`.env` は読みません
- loader の中で自分のサイトを `fetch` したときは、ネットワークに出ずにこの Worker（静的ファイルなら Static Assets）が直接答えます
- Rust のサーバーではないので、並列 SSR、JS の打ち切り（`MOADA_JS_TIMEOUT_MS`）、ヒープの上限（`MOADA_MAX_HEAP_MB`）は使われません。CPU 時間やメモリの上限は Cloudflare の制限に従います
- Workers は UTC で動きます。日時を文字にするときは `timeZone` を指定しないと、ブラウザでの表示とずれて hydration のエラーになります
- モジュールの変数に置いた状態は isolate ごとにばらばらで、いつ消えるかも分かりません。残したいデータは KV や D1 などに置いてください
