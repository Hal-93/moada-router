# スタイル（CSS と Tailwind）

## サイト全体の CSS：`app/app.css`

`app/app.css` を置くと、`moada build` がそれを `build/client/assets/app-<ハッシュ>.css` に出力し、`<Links />` がすべてのページの `<head>` に `<link rel="stylesheet">` を入れます。import は要りません。

## Tailwind CSS（v4）

1. Tailwind の CLI を入れます

   ```bash
   npm install -D tailwindcss @tailwindcss/cli
   ```

2. `app/app.css` に書きます

   ```css
   @import "tailwindcss";

   @theme {
     --color-brand-500: oklch(0.6 0.2 275);
     --color-brand-600: oklch(0.53 0.22 275);
     --font-sans: "Inter", "Hiragino Sans", sans-serif;
   }
   ```

3. あとはクラス名を書くだけです

   ```tsx
   <button className="rounded-lg bg-brand-600 px-4 py-2 text-white hover:bg-brand-500">保存</button>
   ```

`app/app.css` に `tailwindcss` という文字が含まれていると、`moada build` と `moada dev` は `node_modules/.bin/tailwindcss` で変換し、圧縮します。使っているクラスは `app/` 以下のファイルから自動で集めます。`moada dev` ではファイルを保存するたびに CSS も作り直します。

`node_modules/.bin/tailwindcss` が見つからないときはエラーになります。アプリのフォルダか、その上のフォルダに Tailwind を入れてください。

実際の例は `examples/demo` にあります。

## ルートから CSS を import する

ルートモジュールやコンポーネントから CSS ファイルを import することもできます。

```tsx
import "./chart.css";
```

import した CSS は 1 つにまとめて `build/client/assets/routes-<ハッシュ>.css` に出力し、`app.css` のあとに読み込みます。ルートごとには分けません（すべてのページで読み込まれます）。

## `links` エクスポート

外部のフォントやページ固有のスタイルシートは、ルートの `links` で追加します。

```ts
export const links: Route.LinksFunction = () => [
  { rel: "preconnect", href: "https://fonts.googleapis.com" },
  { rel: "stylesheet", href: "https://fonts.googleapis.com/css2?family=Inter:wght@400;600&display=swap" },
];
```

`public/` に置いたファイルは、そのままのパスで配信されます（`public/styles/print.css` → `/styles/print.css`）。

## 未対応

- CSS Modules（`*.module.css`）
- Sass などのプリプロセッサ
- ルートごとの CSS の分割
