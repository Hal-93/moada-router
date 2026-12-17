# ルーティング

`app/routes/` のファイル名から URL を決めます。規約は React Router v7 の flat routes（`@react-router/fs-routes`）と同じです。

## ファイル名の規約

| ファイル | URL | 説明 |
| --- | --- | --- |
| `app/root.tsx` | — | すべてのページを包むルートレイアウト（必須） |
| `routes/_index.tsx` | `/` | インデックスルート |
| `routes/about.tsx` | `/about` | |
| `routes/users.tsx` | `/users` | `users.*` の親レイアウト。子は `<Outlet />` に入る |
| `routes/users._index.tsx` | `/users` | `/users` ちょうどのときに親の中に入る |
| `routes/users.$id.tsx` | `/users/:id` | 動的セグメント |
| `routes/users_.new.tsx` | `/users/new` | 末尾の `_` は親レイアウトにネストしない |
| `routes/_auth.tsx` | — | URL を持たないレイアウト（先頭の `_`） |
| `routes/_auth.login.tsx` | `/login` | `_auth` の中に入る |
| `routes/($lang).docs.tsx` | `/docs`、`/:lang/docs` | `()` で囲むと省略できる |
| `routes/files.$.tsx` | `/files/*` | スプラット（残りすべて）。`params["*"]` で読む |
| `routes/sitemap[.]xml.tsx` | `/sitemap.xml` | `[]` で囲んだ文字はそのまま使う |
| `routes/users.$id/route.tsx` | `/users/:id` | フォルダ形式。同じフォルダに部品を置ける |

`.` が URL の `/` になり、ファイル名の並びがそのままネストになります。拡張子は `.tsx`、`.ts`、`.jsx`、`.js` が使えます。

### どのルートが選ばれるか

複数のルートが当てはまるときは、React Router と同じ点数で選びます（静的なセグメント 10、動的 3、空 1、インデックス +2、スプラット −2）。
`/users/new` は `users.$id` より `users_.new` が優先されます。静的なセグメントは大文字と小文字を区別しません。

どのルートにも当てはまらない URL は、`root` の `ErrorBoundary` に 404 の `ErrorResponse` が渡されます。

## ルートモジュールのエクスポート

| エクスポート | 実行場所 | 役割 |
| --- | --- | --- |
| `default` | 両方 | ページのコンポーネント。`{ loaderData, actionData, params, matches }` を受け取る |
| `loader` | サーバー | 表示に使うデータを返す |
| `action` | サーバー | フォームの送信を処理する |
| `clientLoader` / `clientAction` | ブラウザ | ブラウザで動く loader / action |
| `HydrateFallback` | 両方 | `clientLoader` を待つ間の表示 |
| `ErrorBoundary` | 両方 | このルート以下で起きたエラーの表示。`{ error, params, loaderData }` を受け取る |
| `Layout` | 両方 | `root` だけ。`<html>` を含む外枠（エラー画面でも使われる） |
| `meta` | 両方 | `<title>` や `<meta>` |
| `links` | 両方 | `<link>`（スタイルシート、プリロードなど） |
| `headers` | サーバー | このページの応答ヘッダー |
| `shouldRevalidate` | ブラウザ | 画面遷移や送信のあとで loader を呼び直すか |
| `handle` | 両方 | 任意の値。`useMatches()` で読める |

`loader`・`action`・`headers` と、それだけが使うモジュール（DB など）はブラウザ用のバンドルに入りません。

### リソースルート

`default` エクスポートのないルートは、ページではなく API になります。`loader`（GET）や `action`（POST など）が返した `Response` がそのまま返ります。

```ts
// app/routes/api.time.ts → GET /api/time
export async function loader() {
  return Response.json({ now: new Date().toISOString() });
}
```

## ネストと `<Outlet>`

親ルートは `<Outlet />` の場所に子ルートを描きます。値を子に渡すには `context` を使います。

```tsx
// routes/dashboard.tsx
export default function Dashboard() {
  const user = useCurrentUser();
  return (
    <div className="grid grid-cols-[200px_1fr]">
      <Sidebar />
      <Outlet context={{ user }} />
    </div>
  );
}

// routes/dashboard.settings.tsx
export default function Settings() {
  const { user } = useOutletContext<{ user: User }>();
  return <p>{user.name} の設定</p>;
}
```

## パラメータ

```tsx
// routes/($lang).blog.$slug.tsx → /blog/hello、/en/blog/hello
export async function loader({ params }: Route.LoaderArgs) {
  params.slug; // string
  params.lang; // string | undefined
}
```

コンポーネントでは props の `params` か `useParams()` で読めます。

## リンクと遷移

```tsx
<Link to="/users/1">Alice</Link>
<Link to="/users" prefetch="intent">ユーザー</Link>
<NavLink to="/users" className={({ isActive }) => (isActive ? "font-bold" : "")}>ユーザー</NavLink>
```

- `<Link>` はクライアント遷移します。外部の URL、`target="_blank"`、修飾キー付きのクリックは通常のリンクとして動きます
- `prefetch="intent"` はホバーやフォーカスから 100ms で、`"render"` は表示時に、`"viewport"` は画面に入ったときに、遷移先のデータを先に取得します（10 秒間有効）
- `replace`、`state`、`preventScrollReset`、`reloadDocument` も使えます
- `<NavLink>` は、今の URL と一致すると `aria-current="page"` と `active` クラスを付けます。`end` を付けると完全一致だけを見ます

プログラムから遷移するときは `useNavigate()` を使います。

```tsx
const navigate = useNavigate();
navigate("/users", { replace: true, state: { from: "home" } });
navigate(-1); // 戻る
```

### 相対パス

`to` が `/` で始まらないときは、そのリンクを描いたルートを起点に解決します（React Router と同じ）。

| ルート `users.$id`（`/users/1`）の中で | 行き先 |
| --- | --- |
| `<Link to="edit">` | `/users/1/edit` |
| `<Link to="..">` | `/users`（親ルート） |
| `<Link to=".." relative="path">` | `/users`（URL を 1 段上がる） |
| `<Link to=".">` | `/users/1` |

## スクロール

- 新しいページへ遷移すると先頭へ（URL にハッシュがあればその要素へ）移動します。`preventScrollReset` で止められます
- `<ScrollRestoration />` を置くと、戻る・進む・再読み込みのときに前の位置へ戻します

## 遷移を止める

```tsx
const blocker = useBlocker(({ currentLocation, nextLocation }) => isDirty && currentLocation.pathname !== nextLocation.pathname);

{blocker.state === "blocked" && (
  <dialog open>
    <button onClick={() => blocker.reset()}>とどまる</button>
    <button onClick={() => blocker.proceed()}>移動する</button>
  </dialog>
)}
```

クライアント遷移と戻る・進むを止めます。タブを閉じる・再読み込みする操作には `useBeforeUnload` を使います。
