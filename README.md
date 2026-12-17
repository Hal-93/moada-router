# MoadaRouter

ルートモジュールを React のまま書けて、サーバー・ルーティング・SSR の実行基盤を Rust で動かす React フレームワークです。

- **見慣れた書き方**：`loader` / `action` / `<Form>` / `useFetcher` / `ErrorBoundary` / `meta` / `<Await>`、flat routes のファイル名規約、`+types` の型生成
- **速い**：loader を 2 つ持つページを 50,831 req/s、p99 2.08 ms で返します（[ベンチマーク](docs/benchmarks.md)）
- **マルチコア SSR**：React の描画を CPU コアの数だけの V8 isolate で並列に実行します
- **1 つの実行ファイル**：本番サーバーに Node.js は要りません

```tsx
// app/routes/users.$id.tsx
import type { Route } from "./+types/users.$id";

export async function loader({ params }: Route.LoaderArgs) {
  return { user: await db.users.find(params.id), visitedAt: new Date() };
}

export default function User({ loaderData }: Route.ComponentProps) {
  return <h1>{loaderData.user.name}</h1>;
}
```

## はじめる

```bash
npx create-moada-router@latest my-app
```

`pnpm create moada-router my-app` でも作れます（npm への公開前は [npm での配布](docs/publishing.md) を参照）。

このリポジトリのデモサイトを動かすには：

```bash
npm install
cargo build --release
./target/release/moada dev examples/demo
```

## ドキュメント

- [はじめに](docs/getting-started.md)
- [ルーティング](docs/routing.md)
- [データの読み書き](docs/data.md)
- [スタイル（CSS と Tailwind）](docs/styling.md)
- [API リファレンス](docs/api.md)
- [CLI と設定](docs/cli.md)
- [React Router v7 との違い](docs/differences.md)
- [ベンチマーク](docs/benchmarks.md)
- [アーキテクチャ](docs/architecture.md)
- [npm での配布](docs/publishing.md)

## リポジトリの構成

```
crates/moada-core      ルート探索・マッチング（Rust）
crates/moada-cli       moada コマンド：HTTP サーバー、V8 isolate プール、ビルド、型生成（Rust）
packages/moada-router  ルートモジュールから使う API、SSR ハンドラ、クライアントランタイム（TypeScript）と moada コマンドの入口
packages/create-moada-router  npx create-moada-router（プロジェクトの雛形）
scripts/npm-cli.mjs    OS ごとのバイナリのパッケージ（moada-router-<OS>-*）を作る
examples/demo          Tailwind CSS のデモサイト
examples/basic         最小限の機能見本
bench/                 React Router v7 とのベンチマーク
docs/                  ドキュメント
```

## 開発

```bash
cargo test
```

```bash
npx tsc -p examples/demo && npx tsc -p examples/basic
```

`cargo` が見つからないときは、Homebrew の rustup を PATH に足してください（`export PATH=/opt/homebrew/opt/rustup/bin:$PATH`）。

---

React Router は各権利者の商標です。MoadaRouter は独立したプロジェクトで、React Router のプロジェクトや Shopify Inc. とは関係がなく、承認や後援も受けていません。名前は、比較と互換性の説明のためだけに使っています。
