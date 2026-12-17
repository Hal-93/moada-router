# API リファレンス

すべて `moada-router` から import します。名前と使い方は React Router v7 と同じです。

```ts
import { Link, Form, useLoaderData, redirect } from "moada-router";
```

## ルートモジュールの型

`import type { Route } from "./+types/<ファイル名>"` で読める型です（`moada typegen` が生成）。

| 型 | 用途 |
| --- | --- |
| `Route.LoaderArgs` / `Route.ActionArgs` | `{ request, params }` |
| `Route.ClientLoaderArgs` / `Route.ClientActionArgs` | 上に加えて `serverLoader()` / `serverAction()` |
| `Route.ComponentProps` | `{ loaderData, actionData, params, matches }` |
| `Route.ErrorBoundaryProps` | `{ error, params, loaderData }` |
| `Route.HydrateFallbackProps` | `{ params, loaderData }` |
| `Route.MetaFunction` / `Route.LinksFunction` / `Route.HeadersFunction` | `meta` / `links` / `headers` |
| `Route.ShouldRevalidateFunctionArgs` | `shouldRevalidate` の引数 |

## サーバーの関数（loader / action で使う）

| 関数 | 説明 |
| --- | --- |
| `redirect(url, init?)` | 302（既定）で転送する `Response` を返す |
| `redirectDocument(url, init?)` | クライアント遷移ではなく、ページ全体を読み込み直して転送する |
| `replace(url, init?)` | 履歴を積まずに転送する |
| `data(value, init?)` | ステータスやヘッダーを付けて値を返す。`throw` すると `ErrorBoundary` に届く |
| `isRouteErrorResponse(error)` | `throw new Response()` や `throw data()` から作られたエラーか |

## データのフック

| フック | 戻り値 |
| --- | --- |
| `useLoaderData()` | このルートの loader の値 |
| `useActionData()` | このルートの action の値（なければ `undefined`） |
| `useRouteLoaderData(routeId)` | 指定したルートの loader の値（例：`"root"`、`"routes/users"`） |
| `useRouteError()` | `ErrorBoundary` の中で、起きたエラー |
| `useMatches()` | 今当てはまっているルートの一覧（`{ id, pathname, params, data, handle }`） |
| `useFetcher({ key? })` | `{ state, data, formData, Form, submit, load }` |
| `useFetchers()` | 実行中のすべての fetcher |
| `useRevalidator()` | `{ state, revalidate() }` |
| `useAsyncValue()` / `useAsyncError()` | `<Await>` の中で、決着した値 / エラー |

## 遷移と URL のフック

| フック | 戻り値 |
| --- | --- |
| `useNavigate()` | `navigate(to, { replace, state, preventScrollReset, relative })`、`navigate(-1)` |
| `useNavigation()` | `{ state, location, formMethod, formAction, formData, ... }` |
| `useNavigationType()` | `"PUSH"` / `"REPLACE"` / `"POP"` |
| `useLocation()` | `{ pathname, search, hash, state, key }` |
| `useParams()` | URL のパラメータ |
| `useSearchParams()` | `[URLSearchParams, setSearchParams(next, { replace })]` |
| `useMatch(pattern)` | パターンが今の URL に一致すれば `{ params, pathname }` |
| `useHref(to)` / `useResolvedPath(to)` | 相対パスを解決した URL |
| `useFormAction(action?)` | このルートの action の URL |
| `useSubmit()` | `submit(target, { method, action, encType, navigate, fetcherKey, replace })` |
| `useBlocker(shouldBlock)` | `{ state, location, proceed(), reset() }` |
| `useBeforeUnload(callback)` | タブを閉じる・再読み込みする前に呼ばれる |
| `useOutletContext()` / `useOutlet()` | `<Outlet context>` の値 / 子ルートの要素 |
| `useInRouterContext()` | ルーターの中で描画されているか |

## コンポーネント

| コンポーネント | 主な props |
| --- | --- |
| `<Link>` | `to`、`replace`、`state`、`prefetch`（`none` / `intent` / `render` / `viewport`）、`preventScrollReset`、`reloadDocument`、`relative` |
| `<NavLink>` | `<Link>` の props に加え、`end`、`caseSensitive`。`className` / `style` / `children` に `({ isActive, isPending }) => ...` を渡せる |
| `<Form>` | `method`、`action`、`encType`、`replace`、`navigate`、`fetcherKey`、`preventScrollReset`、`reloadDocument` |
| `<Navigate>` | `to`、`replace`、`state`。描画されると遷移する |
| `<Outlet>` | `context` |
| `<Await>` | `resolve`、`errorElement`、`children`（関数か要素） |
| `<Meta>` / `<Links>` / `<Scripts>` | `root` の `<head>` / `<body>` に置く |
| `<ScrollRestoration>` | `getKey`、`storageKey` |
| `<PrefetchPageLinks>` | `page`。そのページのデータを先に取得する |

## URL のユーティリティ

| 関数 | 説明 |
| --- | --- |
| `matchPath(pattern, pathname)` | パターンに一致すれば `{ params, pathname, pattern }` |
| `generatePath("/users/:id", { id: "1" })` | パラメータを埋めた URL |
| `createSearchParams(init)` | `URLSearchParams` を作る |
| `resolvePath(to, from?)` | 相対パスを解決する |
| `createPath(path)` / `parsePath(url)` | `{ pathname, search, hash }` と文字列の変換 |

## `meta` の書き方

```ts
export const meta: Route.MetaFunction = ({ loaderData, matches }) => [
  { title: "ページのタイトル" },
  { name: "description", content: "説明" },
  { property: "og:image", content: "https://example.com/og.png" },
  { tagName: "link", rel: "canonical", href: "https://example.com/page" },
  { "script:ld+json": { "@context": "https://schema.org", "@type": "Article" } },
];
```

子ルートが `meta` をエクスポートしていないときは、親の `meta` を使います。

## 型のヘルパー

| 型 | 説明 |
| --- | --- |
| `SerializeFrom<typeof loader>` | loader の戻り値がブラウザに届いたときの型 |
| `LoaderFunctionArgs` / `ActionFunctionArgs` | `+types` を使わないときの引数の型 |
| `MetaArgs` / `MetaDescriptor` / `LinkDescriptor` / `HeadersArgs` | `meta` / `links` / `headers` の引数と戻り値 |
