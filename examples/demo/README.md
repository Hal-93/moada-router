# MoadaRouter デモサイト

Tailwind CSS v4 と anime.js で作ったデモサイトです。MoadaRouter の紹介、チュートリアル、主な機能を試せるデモがあります。

```bash
./target/release/moada dev examples/demo --workers 1
```

| ページ | 試せること |
| --- | --- |
| `/` | トップページ（anime.js のアニメーション、`<Link prefetch>`） |
| `/tutorial` | チュートリアル（全 9 ステップ。各ステップから関連するデモへ移れる） |
| `/demos/tasks` | `<Form>`・action・`useFetcher` の楽観的更新・`data()` でのエラー・loader データからの `meta` |
| `/demos/stream` | await しない Promise と `<Await>`、失敗時の `errorElement`、loader からの `fetch` |
| `/demos/search` | `useSearchParams`、`useRevalidator`、`fetcher.load` とリソースルート |
| `/demos/client` | `clientLoader.hydrate`・`HydrateFallback`・`clientAction`（localStorage） |
| `/demos/upload` | `multipart/form-data` のアップロード、`useBlocker` |
| `/demos/errors` | `ErrorBoundary`、`throw data(..., 404)`、本番で隠される想定外のエラー |
| `/benchmark` | React Router v7 とのベンチマーク結果 |

タスクの一覧はメモリに置いているので、ワーカーが複数あるとリクエストごとに中身が違って見えます。`--workers 1` で起動してください。

## Cloudflare Workers に公開する

```sh
npm run preview:workers   # Workers のランタイムで手元で動かす
npm run deploy            # moada-router.hal-93.dev に公開する（wrangler.jsonc）
```
