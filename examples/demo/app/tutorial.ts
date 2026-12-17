// チュートリアルの中身。1 つの手順は、文章・コード・補足・「デモで試す」のかたまりを並べたもの

export type Block =
  | { type: "p"; text: string }
  | { type: "code"; code: string; file?: string; lang?: "tsx" | "bash" | "json" | "css" | "text" }
  | { type: "note"; text: string }
  | { type: "try"; to: string; label: string };

export type Step = { slug: string; title: string; lead: string; minutes: number; blocks: Block[] };

export const STEPS: Step[] = [
  {
    slug: "setup",
    title: "プロジェクトを作る",
    lead: "コマンド 1 つで、すぐ動くアプリができます。",
    minutes: 1,
    blocks: [
      { type: "p", text: "Node.js 20 以降があれば準備は完了です。ターミナルで次のコマンドを実行し、質問に答えていきます。テンプレートは「Tailwind CSS」を選んでください。" },
      { type: "code", lang: "bash", code: "npx create-moada-router@latest my-app" },
      { type: "p", text: "pnpm を使うなら `pnpm create moada-router my-app` です。作り終わったら、開発サーバーを起動します。" },
      { type: "code", lang: "bash", code: "cd my-app\nnpm run dev" },
      { type: "p", text: "http://localhost:3000 を開くと、ようこそページが表示されます。`app/` 以下のファイルを保存すると、ブラウザが自動で読み込み直します。" },
      { type: "code", lang: "text", file: "my-app/", code: "app/\n├── root.tsx          すべてのページを包むレイアウト\n├── app.css           サイト全体の CSS（Tailwind）\n└── routes/\n    ├── _index.tsx    /\n    └── about.tsx     /about\npublic/               そのまま配信するファイル" },
      { type: "note", text: "本番サーバーに Node.js は要りません。`moada` は V8 を内蔵した 1 つの実行ファイルで、npm からは OS に合ったものだけが入ります。" },
    ],
  },
  {
    slug: "routes",
    title: "ページを足す",
    lead: "ファイルを置くだけで、URL ができます。",
    minutes: 3,
    blocks: [
      { type: "p", text: "`app/routes/` にファイルを置くと、ファイル名がそのまま URL になります。`.` は `/` に、`$` で始まる部分はパラメータになります。" },
      { type: "code", lang: "text", code: "routes/_index.tsx        →  /\nroutes/posts.tsx         →  /posts（posts.* の親レイアウト）\nroutes/posts._index.tsx  →  /posts\nroutes/posts.$slug.tsx   →  /posts/:slug" },
      { type: "p", text: "親のルートは `<Outlet />` の場所に子を描きます。一覧とサイドバーを持つブログを作ってみましょう。" },
      {
        type: "code",
        file: "app/routes/posts.tsx",
        code: `import { NavLink, Outlet } from "moada-router";

export default function Posts() {
  return (
    <div className="grid grid-cols-[12rem_1fr] gap-8">
      <nav className="flex flex-col gap-1">
        <NavLink to="/posts/hello">はじめての記事</NavLink>
        <NavLink to="/posts/rust">Rust で速く</NavLink>
      </nav>
      <Outlet />
    </div>
  );
}`,
      },
      {
        type: "code",
        file: "app/routes/posts.$slug.tsx",
        code: `import type { Route } from "./+types/posts.$slug";

export default function Post({ params }: Route.ComponentProps) {
  return <h1>{params.slug} の記事</h1>;
}`,
      },
      { type: "note", text: "`<NavLink>` は、今いるページへのリンクに `active` クラスと `aria-current` を付けます。`prefetch=\"intent\"` を付けると、ホバーした瞬間に次のページのデータを取りにいきます。" },
      { type: "try", to: "/demos", label: "このサイトのデモ一覧も、同じ親子レイアウトで作っています" },
    ],
  },
  {
    slug: "loader",
    title: "データを読む",
    lead: "loader の戻り値が、そのままコンポーネントに届きます。",
    minutes: 3,
    blocks: [
      { type: "p", text: "`loader` はサーバーで動く関数です。戻り値はコンポーネントの `loaderData` になり、型も自動で付きます。" },
      {
        type: "code",
        file: "app/routes/posts.$slug.tsx",
        code: `import type { Route } from "./+types/posts.$slug";

export async function loader({ params }: Route.LoaderArgs) {
  const post = await db.posts.find(params.slug);
  if (!post) throw new Response("見つかりません", { status: 404 });
  return { post, readAt: new Date() };
}

export const meta: Route.MetaFunction = ({ loaderData }) => [
  { title: loaderData?.post.title },
];

export default function Post({ loaderData }: Route.ComponentProps) {
  const { post, readAt } = loaderData;
  return (
    <article>
      <h1>{post.title}</h1>
      <p>{readAt.toLocaleTimeString()} に読み込みました</p>
    </article>
  );
}`,
      },
      { type: "p", text: "`readAt` は文字列ではなく `Date` のまま届きます。`Map`・`Set`・`BigInt` も同じです。`throw new Response(…, { status: 404 })` を投げると、近くの `ErrorBoundary` が 404 を表示します。" },
      { type: "note", text: "画面遷移では、変わったルートの loader だけを呼びます。`/posts/hello` から `/posts/rust` へ移ると、親の `posts` の loader は呼ばれません。" },
      { type: "try", to: "/demos/search", label: "検索のデモで、URL の検索条件から loader を呼び直す様子を見る" },
    ],
  },
  {
    slug: "action",
    title: "データを書く",
    lead: "<Form> と action で、JavaScript なしでも動くフォームを。",
    minutes: 4,
    blocks: [
      { type: "p", text: "`action` はフォームの送信を受けるサーバーの関数です。`<Form method=\"post\">` から送ると action が動き、終わると画面の loader が自動で呼び直されます。" },
      {
        type: "code",
        file: "app/routes/posts.$slug.tsx",
        code: `import { Form, data, useNavigation } from "moada-router";

export async function action({ request, params }: Route.ActionArgs) {
  const form = await request.formData();
  const text = String(form.get("text") ?? "").trim();
  if (!text) return data({ error: "コメントを入力してください" }, 400);
  await db.comments.add(params.slug, text);
  return { ok: true };
}

export default function Post({ loaderData, actionData }: Route.ComponentProps) {
  const sending = useNavigation().state === "submitting";
  return (
    <Form method="post">
      <input name="text" />
      <button disabled={sending}>{sending ? "送信中…" : "送信"}</button>
      {actionData && "error" in actionData && <p>{actionData.error}</p>}
    </Form>
  );
}`,
      },
      { type: "p", text: "`data(値, 400)` で返すとステータスが 400 になり、そのときは loader を呼び直しません。`useNavigation()` で送信中かどうかが分かります。" },
      { type: "note", text: "JavaScript が読み込まれる前でも、`<Form>` はふつうのフォームとして送信できます。" },
      { type: "try", to: "/demos/tasks", label: "タスク管理のデモで、空のまま送って検証エラーを見る" },
    ],
  },
  {
    slug: "fetcher",
    title: "画面を移らずに更新する",
    lead: "useFetcher と楽観的更新で、操作をすぐ画面に反映します。",
    minutes: 3,
    blocks: [
      { type: "p", text: "「いいね」や「完了にする」のように、ページを移らずに action を呼びたいときは `useFetcher()` を使います。送信中の値を表示に使えば、返事を待たずに画面を先に変えられます。" },
      {
        type: "code",
        file: "app/components/like-button.tsx",
        code: `import { useFetcher } from "moada-router";

export function LikeButton({ id, liked }: { id: string; liked: boolean }) {
  const fetcher = useFetcher();
  // 送信中は、送った値を先に使う（楽観的更新）
  const on = fetcher.formData ? fetcher.formData.get("liked") === "true" : liked;
  return (
    <fetcher.Form method="post" action="/likes">
      <input type="hidden" name="id" value={id} />
      <button name="liked" value={String(!on)}>{on ? "♥" : "♡"}</button>
    </fetcher.Form>
  );
}`,
      },
      { type: "p", text: "`fetcher.state` は `idle` → `submitting` → `loading` と進みます。`fetcher.load(\"/api/time\")` を使えば、遷移せずに別のルートの loader だけを呼ぶこともできます。" },
      { type: "try", to: "/demos/tasks", label: "タスクの丸をクリックして、楽観的更新を体験する" },
    ],
  },
  {
    slug: "streaming",
    title: "遅いデータを後から流す",
    lead: "await しない Promise は、HTML を先に返してから届きます。",
    minutes: 3,
    blocks: [
      { type: "p", text: "loader の戻り値に await していない Promise を入れると、ページの枠をすぐに返し、データは届いたものから順に差し込みます。" },
      {
        type: "code",
        file: "app/routes/dashboard.tsx",
        code: `import { Suspense } from "react";
import { Await } from "moada-router";

export async function loader() {
  const stats = fetch("https://api.example.com/stats").then((r) => r.json()); // await しない
  return { user: await getUser(), stats };
}

export default function Dashboard({ loaderData }: Route.ComponentProps) {
  return (
    <>
      <h1>{loaderData.user.name} さん</h1>
      <Suspense fallback={<p>集計中…</p>}>
        <Await resolve={loaderData.stats} errorElement={<p>読み込めませんでした</p>}>
          {(stats) => <Chart data={stats} />}
        </Await>
      </Suspense>
    </>
  );
}`,
      },
      { type: "note", text: "loader の `fetch` は Rust（reqwest）が実行します。待っている間も、同じワーカーで別のリクエストの描画が進みます。" },
      { type: "try", to: "/demos/stream", label: "ストリーミングのデモで、0.7 秒・1.1 秒・1.5 秒の順に埋まる様子を見る" },
    ],
  },
  {
    slug: "client",
    title: "ブラウザで動く loader",
    lead: "localStorage や画面の大きさも、loader で扱えます。",
    minutes: 2,
    blocks: [
      { type: "p", text: "`clientLoader` はブラウザで動く loader です。`serverLoader()` でサーバーの loader も呼べるので、両方のデータを合わせられます。" },
      {
        type: "code",
        file: "app/routes/settings.tsx",
        code: `export async function clientLoader({ serverLoader }: Route.ClientLoaderArgs) {
  const server = await serverLoader();
  return { ...server, theme: localStorage.getItem("theme") ?? "dark" };
}
clientLoader.hydrate = true as const; // 最初の表示でも動かす

export function HydrateFallback() {
  return <p>読み込み中…</p>; // サーバーの HTML にはこれが入る
}`,
      },
      { type: "try", to: "/demos/client", label: "clientLoader のデモで、localStorage にメモを残す" },
    ],
  },
  {
    slug: "styling",
    title: "見た目を整える",
    lead: "Tailwind CSS v4 は、設定なしで使えます。",
    minutes: 2,
    blocks: [
      { type: "p", text: "`app/app.css` は自動で全ページに読み込まれます。中で Tailwind を読み込んでいれば、`moada build` が使っているクラスだけを集めて CSS を作ります。" },
      {
        type: "code",
        file: "app/app.css",
        lang: "css",
        code: `@import "tailwindcss";

@theme {
  --color-brand-500: #5a9599;
  --color-brand-600: #4f8287;
  --font-display: "Oswald", sans-serif;
}`,
      },
      { type: "code", file: "app/routes/_index.tsx", code: `<button className="rounded-lg bg-brand-600 px-4 py-2 text-white hover:bg-brand-500">\n  保存\n</button>` },
      { type: "note", text: "このサイトも Tailwind CSS で作り、アニメーションには anime.js を使っています。ルートから CSS ファイルを import することもできます。" },
    ],
  },
  {
    slug: "deploy",
    title: "本番で動かす",
    lead: "ビルドして、1 つのコマンドで配信します。",
    minutes: 2,
    blocks: [
      { type: "code", lang: "bash", code: "npm run build\nnpm start -- --host 0.0.0.0 --port 8080" },
      { type: "p", text: "`moada build` が `build/` に成果物を作り、`moada start` がそれを配信します。React の描画は CPU コアの数だけのワーカーで並列に行います。" },
      {
        type: "code",
        file: ".env",
        lang: "text",
        code: "DATABASE_URL=postgres://localhost/app\nAPI_KEY=...",
      },
      { type: "p", text: "サーバーのコードからは `process.env.DATABASE_URL` のように環境変数を読めます。アプリのフォルダに `.env` があれば、それも読み込みます。" },
      { type: "note", text: "本番では、loader で起きた想定外のエラーの中身をブラウザに送りません。無限ループやメモリの使いすぎがあっても、そのワーカーだけを作り直して動き続けます。" },
      { type: "try", to: "/benchmark", label: "どれくらい速いかを、ベンチマークで見る" },
    ],
  },
];

export const findStep = (slug: string) => STEPS.findIndex((s) => s.slug === slug);
