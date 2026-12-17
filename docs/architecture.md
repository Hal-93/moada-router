# MoadaRouter アーキテクチャ

MoadaRouter は React Router v7（フレームワークモード）と同等の開発体験を、
Rust 製のサーバー・ルーター・ツールチェーンで高速に提供するフレームワークです。

ユーザーは今まで通り **React (TSX)** でルートモジュールを書きます。
`loader` / `action` / `default export` / `ErrorBoundary` / `meta` などの
React Router v7 のルートモジュール API をそのまま使えることを目標にします。

## 全体像

```
                 ┌──────────────────────── moada (Rust バイナリ) ────────────────────────┐
HTTP リクエスト → │ hyper/axum ─→ moada-core (ルートマッチ) ─→ IsolatePool (V8 × CPUコア数) │ → HTML / JSON
                 │      │                                         │                       │
                 │      └─ 静的アセット配信 (メモリキャッシュ)          └─ loader/action 実行  │
                 │                                                   + ストリーミング SSR  │
                 └────────────────────────────────────────────────────────────────────────┘
ブラウザ: moada-router (npm) が hydrate → クライアント遷移は /__moada/data?path=... の JSON を取得
```

| レイヤー | 実装 | React Router v7 での相当 |
| --- | --- | --- |
| ルート定義・ファイルベースルーティング | `crates/moada-core`（Rust） | `@react-router/fs-routes`、`routes.ts` |
| URL マッチング・ランキング | `crates/moada-core`（Rust） | `matchRoutes` |
| HTTP サーバー・CLI | `crates/moada-cli`（tokio + axum） | `@react-router/serve` / Express |
| JS 実行 (loader/action/SSR) | V8 isolate プール（`deno_core`） | Node.js |
| ビルド | `moada build`（esbuild と Tailwind CLI を呼ぶ） | Vite プラグイン |
| クライアントランタイム | `packages/moada-router`（TS） | `react-router` |

## 速くなる理由

1. **マルチコア SSR**：Node は 1 プロセス 1 スレッドで SSR しますが、MoadaRouter は
   CPU コア数ぶんの V8 isolate をプールして、リクエストを並列に処理します。
2. **ルーティングとデータの経路を Rust に置く**：マッチング、ヘッダー処理、静的ファイル配信、
   圧縮などを JS に渡さずに済ませます。
3. **loader の並列実行**：マッチしたルートの loader は同時に起動します（v7 と同じ挙動）。
4. **ビルドをネイティブにする**：Vite（JS）のオーケストレーションを Rust の CLI に置き換えます。

## ファイルベースルーティング

規約は [ルーティング](routing.md) を見てください。探索とランキングは `crates/moada-core` が行い、ブラウザ側では `packages/moada-router/src/matcher.ts` が同じ規則で動きます。

## リクエストの流れ

1. Rust（axum）がリクエストを受ける。`/assets/*` などの静的ファイルはメモリからそのまま返す
2. `moada-core` で URL をマッチし、マッチ結果を JSON にして V8 isolate の受信箱に入れる。JS は毎回同じスクリプト（`__moada_pump()`）から `op_moada_next` で取り出すので、リクエストごとにスクリプトをコンパイルしない
3. JS（`moada-router/server`）が action を実行し、loader を並列に実行して、`renderToPipeableStream` で HTML をストリーミングする
4. JS は `op_moada_head` でステータスとヘッダーを、`op_moada_chunk` で HTML の断片を Rust に渡す。Rust はそれを届いた順に HTTP のチャンクとして送る

ブラウザでの遷移では `/__moada/data?path=...`（GET）と `/__moada/action?path=...`（POST）を呼びます。
応答は NDJSON で、1 行目が loader データ、続く行が遅延データの結果です（詳しくは下の「データのやり取り」）。

JS のない環境でも `<Form method="post">` は通常のフォーム送信として動きます（プログレッシブエンハンスメント）。

### 1 つの isolate で複数のリクエストを処理する

各ワーカーはリクエストを受け取ると、スクリプトを開始してすぐに次のリクエストを受け付けます（1 isolate あたり最大 128 件）。
`fetch` や遅い loader を待つ間も、同じ isolate で別のリクエストの描画が進みます。
JS の実行そのものは 1 isolate につき 1 スレッドなので、CPU を使う処理はワーカーの数だけ並列になります。

### ストリーミングと遅延データ（defer）

loader が返したオブジェクトの直下にある Promise は、await せずにそのまま返せます（React Router v7 と同じ）。

```tsx
export async function loader() {
  const slow = fetch("https://api.example.com/slow").then((r) => r.json());
  return { fast: "すぐ出す", slow };
}

export default function Page() {
  const { fast, slow } = useLoaderData<typeof loader>();
  return (
    <Suspense fallback={<p>読み込み中…</p>}>
      <Await resolve={slow} errorElement={<p>失敗しました</p>}>
        {(data) => <p>{data.title}</p>}
      </Await>
    </Suspense>
  );
}
```

- サーバーは Promise を `{"$t": "P", "v": <id>}` という印に置き換えて HTML を先に返します
- Promise が決着すると `<script>` を HTML ストリームに差し込み、ブラウザ側の Promise を決着させます
- `<script>` を差し込むのは、React が 1 回分の書き出しを終えた区切り（読み残しがない時点）に限ります。React は 1 回の書き出しを同期的に行うので、この時点は必ずタグの境目です
- 5 秒以内に決着しないものは reject として送ります（React Router の `streamTimeout` と同じ）
- クローラー（User-Agent で判定）には、すべてそろってから返します

### fetch

loader と action から `fetch` を使えます。実際の通信は Rust の reqwest（rustls）が行い、接続プールはワーカーのスレッドごとに持ちます。
タイムアウトは 30 秒で、`AbortSignal` も使えます。

### リソースルート

`default` エクスポートのないルートは、loader（GET）と action（POST）が返した `Response` をそのまま返します（例：`routes/api.time.ts`）。

### クライアントバンドルからサーバーコードを除く

`moada build` は各ルートモジュールのエクスポートを調べ、クライアント用エントリでは
`default` / `ErrorBoundary` / `Layout` / `meta` / `links` / `handle` / `HydrateFallback` / `clientLoader` / `clientAction` / `shouldRevalidate` だけを import します。
`loader` / `action` と、それだけが使うモジュール（DB アクセスなど）は esbuild の tree-shaking で消えます。

## データのやり取り（クライアント遷移）

- **どの loader を呼ぶかはブラウザが決める**：ブラウザにもマッチャー（`matcher.ts`、Rust と同じ規則）があり、遷移先のルートを先に求めます。
  v7 と同じく、新しく描くルート・パラメータが変わったルート・検索条件が変わったとき・action の後・`revalidate()` のときだけ呼び直し、
  `shouldRevalidate` があればその判断に従います。呼ぶ必要のあるサーバーの loader だけを `/__moada/data?path=/x?_routes=a,b` で頼み、
  なければ通信しません。`clientLoader` があるルートはブラウザで実行します（`serverLoader()` でサーバーの loader を呼べます）
- **送信は 2 段階**：`/__moada/action` は action だけを実行して結果を返し、ブラウザが続けて必要な loader を頼みます（v7 と同じ）。
  `clientAction` があればそちらを使います。JS なしのフォーム送信（ドキュメントへの POST）は 1 回の応答で action と描画まで行います
- **シリアライズ**（`serialize.ts`）：JSON にない値は `{"$t": 種類, "v": 値}` に置き換えます。
  `undefined`、`NaN` / `±Infinity` / `-0`、`BigInt`、`Date`、`RegExp`、`URL`、`Map`、`Set`、`Error`、`Promise` を送れます。
  Promise は id に置き換え、決着したら `[id, ok, 値]` を NDJSON の行（ドキュメントでは `<script>`）で送ります。決着した値の中の Promise も続けて送れます
- **リクエスト本文**はバイト列のまま `op_moada_body` で JS に渡します。`multipart/form-data` は JS 側（`runtime.js`）で `FormData` / `File` にします（上限 16MB）
- **応答ヘッダー**：外側のルートから順に、`headers` エクスポートがあればそれで決め、なければ親に loader / action のヘッダーを重ねます。`Set-Cookie` はすべて引き継ぎます。
  クライアント遷移の応答（data / action）にも同じヘッダーが付くので、action で設定した Cookie もブラウザに届きます
- **型生成**：`moada build` / `moada dev` / `moada typegen` が `.moada/types/app/**/+types/*.ts` を作ります。
  tsconfig.json に `"rootDirs": [".", "./.moada/types"]` を足すと、`import type { Route } from "./+types/users"` で
  `Route.LoaderArgs`、`Route.ComponentProps`（`loaderData` は Date や Map のまま）などが使えます
- **dev の自動リロード**：`moada dev` は再ビルドのたびに `/__moada/events`（Server-Sent Events）で知らせ、ブラウザはページを読み込み直します（HMR ではありません）

関連：[ベンチマーク](benchmarks.md)、[React Router v7 との違い](differences.md)
