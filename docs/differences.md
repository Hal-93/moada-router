# React Router v7 との違い

ルートモジュールの書き方（エクスポート、フック、コンポーネント、ファイル名の規約）は React Router v7 のフレームワークモードと同じです。import 元を `react-router` から `moada-router` に変えれば、多くのルートはそのまま動きます。

## 違う点

- **isolate ごとに状態が分かれる**：モジュールのトップレベル変数（インメモリ DB など）は isolate ごとに別物です。
  Node をクラスタモードで動かした場合と同じで、状態は DB などの外部に置く前提です。
  `examples/basic` のインメモリ DB は、ワーカーが複数あるとリクエストごとに中身が違って見えます（確認するなら `--workers 1`）
- サーバーでは Node の組み込みモジュール（`fs`、`crypto` など）と `Buffer` が使えません。`process` は `process.env` だけがあります
- 未対応：セッションと Cookie のヘルパー（`createCookie`、`createCookieSessionStorage`）、ミドルウェアと `context`、
  `routes.ts` による設定ファイルでのルート定義、SPA モードとプリレンダリング、View Transitions、HMR、ルートごとのコード分割（`lazy`）
- `<Link prefetch>` は v7 のような `<link rel="prefetch">` ではなく、データを先に取得して 10 秒間メモリに持ちます
- `fetch` の応答はまとめて受け取ります（応答本文のストリーミングは未対応）
- ビルドは Vite ではなく esbuild です。Vite のプラグインは使えません。CSS は `app/app.css`（Tailwind 可）と、ルートからの CSS の import に対応しています（[スタイル](styling.md)）

## 対応している機能

- [x] ファイルベースルート探索、ネストしたマッチング、ランキング（`moada-core`、ブラウザ側は `matcher.ts`）
- [x] HTTP サーバーと V8 isolate プール（1 isolate で複数リクエストを並行処理）
- [x] `loader` / `action`、`redirect()` / `redirectDocument()` / `replace()` / `data()`、`headers` エクスポート
- [x] `clientLoader`（`hydrate`）/ `clientAction` / `HydrateFallback` / `shouldRevalidate`
- [x] ストリーミング SSR（`renderToPipeableStream`）とハイドレーション
- [x] 遅延データ：`<Await>`、`useAsyncValue`、`useAsyncError`（入れ子の Promise も可）
- [x] シリアライズ：Date・Map・Set・BigInt・undefined・Error など（turbo-stream 相当）
- [x] 必要な loader だけを呼ぶクライアント遷移（呼ぶものがなければ通信しない）
- [x] `useFetcher` / `useFetchers` / `useRevalidator` / `useBlocker` / `useBeforeUnload`
- [x] `<Link>`（相対パス、`prefetch`、`state`、`preventScrollReset`、`reloadDocument`）、`<NavLink>`、`<Navigate>`
- [x] `<Form>`（`navigate={false}`、`fetcherKey`、`encType`、`reloadDocument`）、`useSubmit`、`multipart/form-data`
- [x] `useNavigate`（数値・相対パス）、`useHref`、`useResolvedPath`、`useFormAction`、`useMatch`、`matchPath`、`generatePath`
- [x] `useSearchParams`（セッター付き）、`<Outlet context>` / `useOutletContext`、`useNavigationType`、`useMatches`
- [x] ルートコンポーネントへの props（`loaderData`、`actionData`、`params`、`matches`）
- [x] `ErrorBoundary`、`meta`（`script:ld+json` など）、`links`、`<ScrollRestoration>`
- [x] 型生成（`+types`）
- [x] `moada dev`（再ビルドとブラウザの自動リロード）、`moada build`、`moada start`、`moada typegen`
- [x] `fetch`（Rust の reqwest で実行）、リソースルート
- [x] React Router v7 とのベンチマーク（`bench/`）

## まだないもの

セッションと Cookie のヘルパー、ミドルウェアと `context`、`routes.ts`、HMR、ルートごとのコード分割、
SPA モードとプリレンダリング、別のマシンから負荷をかけたベンチマーク。

> React Router は各権利者の商標です。MoadaRouter は独立したプロジェクトで、React Router のプロジェクトや Shopify Inc. とは関係がなく、承認や後援も受けていません。
