# はじめに

## プロジェクトを作る

```bash
npx create-moada-router@latest my-app
```

pnpm なら `pnpm create moada-router my-app`、yarn なら `yarn create moada-router my-app` です。フォルダ名、テンプレート（Tailwind CSS か Minimal）、依存パッケージを入れるか、git リポジトリを作るかを順に聞かれます。

```bash
cd my-app
npm run dev
```

http://localhost:3000 を開きます。`app/` 以下のファイルを保存すると再ビルドし、ブラウザも自動で読み込み直します。

必要なものは Node.js 20 以降だけです。`moada` コマンドは、OS ごとのビルド済みバイナリ（`moada-router-<OS>-*`）として一緒に入ります。対応しているのは macOS（Apple Silicon、Intel）、Linux（x64、arm64、glibc）、Windows（x64）です。

### オプション

| オプション | 説明 |
| --- | --- |
| `-t, --template <名前>` | `tailwind`（既定）か `minimal` |
| `--deploy <先>` | `server`（既定・`moada start`）か `workers`（Cloudflare Workers。`wrangler.jsonc` と `deploy` スクリプトが付く） |
| `--pm <名前>` | `npm` / `pnpm` / `yarn` / `bun`。既定は起動に使ったもの |
| `--no-install` | 依存パッケージを入れない |
| `--no-git` | git リポジトリを作らない |
| `-y, --yes` | 質問せずに既定値で作る（CI 向け） |

アニメーションを止めるには `MOADA_NO_ANIMATION=1`、色を消すには `NO_COLOR=1` を付けます。

## このリポジトリで動かす

フレームワーク自体を開発するときは、Rust 1.85 以降も必要です。

```bash
git clone <このリポジトリ> && cd MoadaRouter
npm install
cargo build --release
./target/release/moada dev examples/demo
```

## アプリの構成

```
my-app/
├── app/
│   ├── root.tsx            ルートレイアウト（必須）
│   ├── app.css             サイト全体の CSS（任意。Tailwind も可）
│   └── routes/
│       ├── _index.tsx      /
│       ├── users.tsx       /users（users.* の親レイアウト）
│       └── users.$id.tsx   /users/:id
├── public/                 そのまま配信するファイル（favicon など）
├── package.json
└── tsconfig.json
```

`package.json` には React と `moada-router`、開発用に esbuild と TypeScript を入れます。

```json
{
  "type": "module",
  "dependencies": { "moada-router": "*", "react": "^19", "react-dom": "^19" },
  "devDependencies": { "esbuild": "*", "typescript": "*", "@types/react": "^19", "@types/react-dom": "^19" }
}
```

`tsconfig.json` の `rootDirs` は、ルートごとの型（`./+types/...`）を読むために必要です。

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "jsx": "react-jsx",
    "strict": true,
    "noEmit": true,
    "skipLibCheck": true,
    "lib": ["ES2022", "DOM", "DOM.Iterable"],
    "rootDirs": [".", "./.moada/types"]
  },
  "include": ["app", ".moada/types"]
}
```

`.gitignore` には `build/` と `.moada/` を入れます。

## 最初のルート

`app/root.tsx`：すべてのページを包むレイアウトです。`<Meta />`、`<Links />`、`<Scripts />` は必ず置きます。

```tsx
import { Links, Meta, Outlet, Scripts, ScrollRestoration } from "moada-router";

export function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ja">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <Meta />
        <Links />
      </head>
      <body>
        {children}
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}

export default function Root() {
  return <Outlet />;
}
```

`app/routes/users.$id.tsx`：サーバーで動く `loader` と、それを表示するコンポーネントです。

```tsx
import { Link } from "moada-router";
import type { Route } from "./+types/users.$id";

export async function loader({ params }: Route.LoaderArgs) {
  const user = await db.users.find(Number(params.id));
  if (!user) throw new Response("見つかりません", { status: 404 });
  return { user };
}

export const meta: Route.MetaFunction = ({ loaderData }) => [{ title: loaderData?.user.name }];

export default function User({ loaderData }: Route.ComponentProps) {
  return (
    <main>
      <h1>{loaderData.user.name}</h1>
      <Link to="..">一覧へ</Link>
    </main>
  );
}
```

`Route.ComponentProps` の `loaderData` には、loader の戻り値の型がそのまま付きます（`Date` は `Date` のまま）。型は `moada dev` / `moada build` / `moada typegen` が `.moada/types/` に生成します。

## 本番で動かす

```bash
./target/release/moada build my-app
```

```bash
./target/release/moada start my-app --port 8080
```

`build/` に成果物ができ、`start` はそれを配信します。ワーカー（V8 isolate）の数は、既定で macOS なら高性能コアの数、それ以外は CPU の数です。詳しくは [CLI と設定](cli.md) を見てください。

## 次に読むもの

- [ルーティング](routing.md)
- [データの読み書き](data.md)
- [スタイル（CSS と Tailwind）](styling.md)
