# データの読み書き

データの流れは React Router v7 と同じです。表示に使うデータは `loader` で読み、変更は `action` で行います。action が成功すると、画面の loader が自動で呼び直されます。

## loader

`loader` はサーバーで動き、戻り値がコンポーネントの `loaderData` になります。

```tsx
import type { Route } from "./+types/users";

export async function loader({ request, params }: Route.LoaderArgs) {
  const q = new URL(request.url).searchParams.get("q") ?? "";
  return { users: await db.users.search(q), fetchedAt: new Date() };
}

export default function Users({ loaderData }: Route.ComponentProps) {
  loaderData.fetchedAt; // Date のまま
}
```

- 同じページに当てはまるルートの loader は、すべて同時に実行します
- コンポーネントの中からは `useLoaderData()`、親ルートのデータは `useRouteLoaderData("routes/users")` で読めます
- `throw new Response("見つかりません", { status: 404 })` を投げると、`ErrorBoundary` に `ErrorResponse` が届きます
- `throw redirect("/login")` か `return redirect("/login")` で転送します

### 送れる値

戻り値は JSON にできない値も型を保ったままブラウザに届きます。

`undefined`、`NaN`、`Infinity`、`-0`、`BigInt`、`Date`、`RegExp`、`URL`、`Map`、`Set`、`Error`、`Promise`（入れ子も可）

関数やクラスのインスタンスは送れません。

### ステータスとヘッダー

```ts
import { data } from "moada-router";

export async function loader() {
  return data({ items }, { status: 200, headers: { "Cache-Control": "max-age=60" } });
}

// ページの応答ヘッダーを決める。なければ loader / action のヘッダーを使う
export function headers({ loaderHeaders, parentHeaders }: Route.HeadersArgs) {
  return { "Cache-Control": loaderHeaders.get("Cache-Control") ?? "no-store" };
}
```

`Set-Cookie` はどのルートのものもすべて応答に付きます。

## action とフォーム

```tsx
import { Form, data, useNavigation } from "moada-router";

export async function action({ request }: Route.ActionArgs) {
  const form = await request.formData();
  const title = String(form.get("title") ?? "").trim();
  if (!title) return data({ error: "タイトルを入力してください" }, 400);
  await db.tasks.add(title);
  return { ok: true };
}

export default function Tasks({ loaderData, actionData }: Route.ComponentProps) {
  const navigation = useNavigation();
  return (
    <Form method="post">
      <input name="title" />
      <button disabled={navigation.state === "submitting"}>追加</button>
      {actionData && "error" in actionData && <p>{actionData.error}</p>}
    </Form>
  );
}
```

- `<Form>` は送信をクライアントで処理し、action を実行してから必要な loader を呼び直します
- action が 400 以上を返したときは、loader を呼び直しません
- JavaScript が無効でも、通常のフォーム送信として同じように動きます
- `method="get"` のフォームは、入力値を検索条件にしてその URL へ遷移します
- `encType="multipart/form-data"` でファイルを送れます。サーバーでは `form.get("file")` が `File` になります（上限 16MB）
- 1 つの action で複数の操作を扱うときは、`<button name="intent" value="delete">` のように送信ボタンの値で分けます

プログラムから送るときは `useSubmit()` を使います。

```ts
const submit = useSubmit();
submit({ id: "1" }, { method: "post", encType: "application/json" });
```

### 送信中の表示

`useNavigation()` で、今の遷移の状態（`idle` / `loading` / `submitting`）と送信中の `formData` が分かります。送信中の値を表示に使うと、応答を待たずに画面を先に変えられます（楽観的更新）。

## fetcher：URL を変えずに読み書きする

一覧の各行の「完了」「削除」のように、ページを移らずに action を呼ぶときは `useFetcher()` を使います。

```tsx
function TaskRow({ task }: { task: Task }) {
  const fetcher = useFetcher();
  const done = fetcher.formData ? fetcher.formData.get("done") === "true" : task.done; // 楽観的更新
  return (
    <fetcher.Form method="post">
      <input type="hidden" name="id" value={task.id} />
      <button name="done" value={String(!done)}>{done ? "✓" : "○"}</button>
    </fetcher.Form>
  );
}
```

- `fetcher.state`（`idle` / `submitting` / `loading`）、`fetcher.data`（action や loader の戻り値）、`fetcher.formData` が使えます
- `fetcher.load("/api/time")` で、遷移せずに別のルートの loader を呼べます
- `fetcher.submit(data, options)` は `useSubmit()` と同じ引数です
- 実行中のすべての fetcher は `useFetchers()` で読めます

## 呼び直し

次のときに loader を呼び直します（v7 と同じ）。

- 新しく表示するルート
- パラメータが変わったルート
- URL の検索条件が変わったとき
- action が成功したあと（fetcher の action も含む）
- `useRevalidator().revalidate()` を呼んだとき

呼び直すかどうかをルートごとに決めるには `shouldRevalidate` をエクスポートします。

```ts
export function shouldRevalidate({ currentUrl, nextUrl, defaultShouldRevalidate }: Route.ShouldRevalidateFunctionArgs) {
  if (currentUrl.pathname === nextUrl.pathname) return false;
  return defaultShouldRevalidate;
}
```

呼ぶ必要のある loader がなければ、サーバーに通信しません。

## ストリーミング（遅延データ）

loader の戻り値に await していない Promise を入れると、HTML を先に返し、Promise の結果はあとから届きます。

```tsx
import { Suspense } from "react";
import { Await } from "moada-router";

export async function loader() {
  const reviews = db.reviews.slow(); // await しない
  return { product: await db.products.get(1), reviews };
}

export default function Product({ loaderData }: Route.ComponentProps) {
  return (
    <>
      <h1>{loaderData.product.name}</h1>
      <Suspense fallback={<p>読み込み中…</p>}>
        <Await resolve={loaderData.reviews} errorElement={<p>読み込めませんでした</p>}>
          {(reviews) => <Reviews items={reviews} />}
        </Await>
      </Suspense>
    </>
  );
}
```

- 失敗したときは `errorElement` を表示します。その中では `useAsyncError()` でエラーを読めます
- `children` に関数でなく要素を渡したときは、その中で `useAsyncValue()` で値を読めます
- 5 秒以内に決着しない Promise は失敗として扱います
- 検索エンジンのクローラーには、すべての Promise が決着してから HTML を返します

## clientLoader と clientAction

ブラウザで動く loader / action です。ブラウザにしかない情報（localStorage、画面の大きさ）を使うときや、クライアント側でキャッシュするときに使います。

```tsx
export async function loader() {
  return { user: await db.users.current() };
}

export async function clientLoader({ serverLoader }: Route.ClientLoaderArgs) {
  const server = await serverLoader(); // サーバーの loader を呼ぶ
  return { ...server, theme: localStorage.getItem("theme") };
}
clientLoader.hydrate = true as const; // 最初の表示でも実行する

export function HydrateFallback() {
  return <p>読み込み中…</p>; // clientLoader を待つ間に表示する（サーバーの HTML にはこれが入る）
}

export async function clientAction({ request }: Route.ClientActionArgs) {
  const form = await request.formData();
  localStorage.setItem("theme", String(form.get("theme")));
  return { ok: true };
}
```

- `clientLoader.hydrate` がないときは、最初の表示ではサーバーの loader の結果を使い、画面遷移のときだけ `clientLoader` を実行します
- サーバーに `loader` がないルートの `clientLoader` は、最初の表示でも必ず実行します
- `clientAction` からは `serverAction()` でサーバーの action を呼べます

## loader から外部 API を呼ぶ

loader と action では `fetch` が使えます。通信は Rust（reqwest）が行います。

```ts
export async function loader({ request }: Route.LoaderArgs) {
  const res = await fetch("https://api.example.com/items", { signal: request.signal });
  return { items: await res.json() };
}
```

タイムアウトは 30 秒です。応答本文はまとめて受け取ります（ストリーミングでは読めません）。

## 環境変数

DB の接続先や API キーは、サーバーで動くコードから `process.env` で読みます。

```ts
export async function loader() {
  const res = await fetch("https://api.example.com/items", {
    headers: { Authorization: `Bearer ${process.env.API_TOKEN}` },
  });
  return { items: await res.json() };
}
```

アプリのフォルダに `.env` を置くと、起動時に読み込みます（`moada dev` では再ビルドのたびに読み直します）。同じ名前の変数があれば、プロセスの環境変数が優先されます。

```bash
# .env（git に入れない）
DATABASE_URL=postgres://localhost/app
API_TOKEN="abc 123"   # 空白や # を含む値は "..." で囲む
```

- `process.env` はサーバーでだけ使えます。ブラウザ用のバンドルには入らないので、秘密の値がブラウザに漏れることはありません（ブラウザで読もうとするとエラーになります）
- `process.env.NODE_ENV` はビルド時に `"production"` に置き換わります

## 状態の置き場所

サーバーのモジュールのトップレベル変数は、ワーカー（V8 isolate）ごとに別々です。ワーカーが複数あるとき、インメモリの値はリクエストごとに違って見えます。データは DB や外部のストアに置いてください。開発中に確認するなら `--workers 1` で起動します。
