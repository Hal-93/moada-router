# MoadaRouter ドキュメント

MoadaRouter は、React Router v7（フレームワークモード）と同じ書き方のまま、サーバー・ルーティング・SSR の実行基盤を Rust に置き換えたフレームワークです。

## 使う

| ドキュメント | 内容 |
| --- | --- |
| [はじめに](getting-started.md) | `npx create-moada-router` でのプロジェクト作成、最初のルート、本番の起動 |
| [ルーティング](routing.md) | ファイル名の規約、ネスト、パラメータ、リンクと相対パス |
| [データの読み書き](data.md) | loader / action、フォーム、fetcher、ストリーミング、clientLoader |
| [スタイル（CSS と Tailwind）](styling.md) | `app/app.css`、Tailwind CSS v4、CSS の import |
| [API リファレンス](api.md) | `moada-router` が提供するすべての関数・フック・コンポーネント |
| [CLI と設定](cli.md) | `moada dev / build / start / typegen`、環境変数、デプロイ、Cloudflare Workers |

## 知る

| ドキュメント | 内容 |
| --- | --- |
| [React Router v7 との違い](differences.md) | 対応している機能、違う点、まだないもの |
| [ベンチマーク](benchmarks.md) | 測り方、結果、高速化の記録 |
| [アーキテクチャ](architecture.md) | 内部の仕組み（Rust と V8 のやり取り、通信の形式） |
| [npm での配布](publishing.md) | パッケージの構成と、公開の手順 |

## サンプル

- `examples/demo`：Tailwind CSS で作ったデモサイト。主な機能をすべて触れます
- `examples/basic`：最小限の機能見本
