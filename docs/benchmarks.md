# ベンチマーク

## 測り方

```bash
bench/run.sh 10 64 /users/1   # 秒数・同時接続数・パス。両方を起動して oha で測る
bench/quick.sh 1 /users/1 64  # MoadaRouter だけ（ワーカー数・パス・同時接続数）
```

必要なもの：`oha`（`brew install oha`）、`bench/rr7` での `npm install`。

`bench/run.sh` で、同じ内容のアプリを React Router v7 と MoadaRouter で動かして比べます。MoadaRouter だけを素早く測るときは `bench/quick.sh [ワーカー数] [パス] [同時接続数]` を使います。

## 結果

Apple M5 Pro（高性能コア 5 + 高効率コア 10）、`oha`、10 秒、同時接続 64。どちらもストリーミング SSR。
比べるアプリは同じ内容です（`bench/rr7/app` と `bench/moada-app/app`。`examples/basic` は機能の見本なので別）：

| サーバー | `/users/1`（loader 2 つ） | p50 | p99 | `/`（loader なし） |
| --- | --- | --- | --- | --- |
| React Router v7（Node、`react-router-serve`） | 2,198 req/s | 28.7 ms | 37.4 ms | 2,744 req/s |
| MoadaRouter（ワーカー 1） | 28,422 req/s | 2.2 ms | 3.0 ms | 39,917 req/s |
| MoadaRouter（既定：ワーカー 5） | 50,831 req/s | 1.2 ms | 2.1 ms | 52,254 req/s |

注意：
- まだ対等な比較ではありません。React Router v7 は turbo-stream でのシリアライズや modulepreload の出力など、1 リクエストでより多くの仕事をしています
- 5 万 req/s 台の頭打ちは、同じマシンで動く `oha` との CPU の取り合いによるものです（React を通らない `/api/time` でも約 6 万 req/s で止まります）

## 高速化の記録（`/users/1`、ワーカー 1 個）

| 段階 | req/s | p99 |
| --- | --- | --- |
| `renderToString`（ストリーミングなし） | 30,585 | 2.7 ms |
| `renderToReadableStream` に切り替え | 17,023 | 7.5 ms |
| React の Node 版（`renderToPipeableStream`）に切り替え | 23,988 | 3.8 ms |
| リクエストごとのコンパイルをやめる・ルート一覧を state から外す | 33,010 | 2.5 ms |
| v7 の機能を追加（fetcher、clientLoader、シリアライズ、headers など）| 24,754 | 5.6 ms |
| ルートの matches の使い回し・絶対パスの Link と headers の近道 | 28,422 | 3.0 ms |

効いたもの：

1. **React の Node 版を使う**：ブラウザ版は動的な文字列ごとに `TextEncoder.encode()` で Uint8Array を作り、2KB のバッファへ写します。
   V8 は 64 バイトを超える TypedArray をヒープの外に確保するので、これが重い原因でした。Node 版は文字列を 4KB のバッファへ `encodeInto` で直接書きます。
   Node の組み込みモジュール（`util`、`async_hooks`、`crypto`、`stream`）は、build 時に `moada-router/shims/*` へ差し替えます。
   `Buffer` は `byteLength` だけを持つものを、サーバーバンドルにだけ注入します
2. **書き出しをまとめる**：Node 版は 1 回分の書き出しの最後に `flush()` を呼ぶので、そこまでの断片を 1 つにまとめて 1 回の op で送ります。遅延データの `<script>` もこの区切りで差し込みます
3. **スクリプトをコンパイルしない**：リクエストを受信箱に入れ、毎回同じソースの `__moada_pump()` を実行します。届いているリクエストはまとめて 1 回の実行で処理します
4. **state を小さくする**：ルート一覧はクライアントバンドルに埋め込み、毎回の HTML と JSON から外しました
5. **ワーカー数とスレッド数**：Apple Silicon では高効率コアで JS を動かすと遅く、高性能コアの数より増やすとむしろ遅くなります。既定のワーカー数を高性能コアの数にし、HTTP 側の tokio のスレッドも `ワーカー数 / 2`（1〜8）に絞りました（`MOADA_HTTP_THREADS` で変えられます）

効かなかったもの：`MessageChannel` を microtask で配送する、`TextEncoder` を JS で書く、V8 の新世代ヒープを広げる（どれも ±3% 以内）。

V8 のプロファイルは `MOADA_V8_FLAGS="--prof --logfile=v8.log --no-logfile-per-isolate"` で取り、`node --prof-process v8.log` で読めます。

> React Router は各権利者の商標です。MoadaRouter は独立したプロジェクトで、React Router のプロジェクトや Shopify Inc. とは関係がなく、承認や後援も受けていません。
