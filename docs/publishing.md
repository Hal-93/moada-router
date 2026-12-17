# npm での配布

`moada` は Rust で書いた実行ファイルなので、esbuild や Biome と同じ方法で npm に載せます。OS ごとのビルド済みバイナリを別のパッケージにし、本体の `optionalDependencies` に並べます。npm、pnpm、yarn、bun は、`os` と `cpu` が合うものだけを入れます。

## パッケージの構成

| パッケージ | 中身 |
| --- | --- |
| `moada-router` | ルートモジュールから使う API（TypeScript のソース）と、`moada` コマンドの入口 `bin/moada.js` |
| `moada-router-darwin-arm64` など 5 つ | `bin/moada`（ビルド済みバイナリ）だけ。`os` / `cpu`（Linux は `libc` も）で入る環境を絞る |
| `create-moada-router` | `npx create-moada-router` の本体とテンプレート。依存パッケージはない |

`bin/moada.js` は次の順でバイナリを探して起動します。

1. 環境変数 `MOADA_BINARY`
2. `moada-router-<OS>-<CPU>` のパッケージ
3. このリポジトリの `target/release/moada`（ワークスペースで開発しているとき）

シグナル（Ctrl+C など）はバイナリに渡し、終了コードもそのまま返します。

> バイナリのパッケージ名を変えるときは、`packages/moada-router/bin/moada.js` の `PLATFORMS`、`packages/moada-router/package.json` の `optionalDependencies`、`scripts/npm-cli.mjs` の名前をそろえて変えてください。

## 公開の手順

GitHub Actions（`.github/workflows/release.yml`）で行います。

1. 3 つの `package.json`（`packages/moada-router`、`packages/create-moada-router`、`optionalDependencies` の版）のバージョンを上げます
2. リポジトリの Secrets に `NPM_TOKEN` を登録します（初回だけ）
3. `v0.1.0` のようなタグを push します

ワークフローは 5 つの環境で `cargo build --release` を行い、`scripts/npm-cli.mjs` でパッケージを作ってから、バイナリのパッケージ、`moada-router`、`create-moada-router` の順に公開します。手動で起動すると、公開せずにビルドだけ確かめることもできます。

## 公開する前に手元で試す

```bash
node scripts/npm-cli.mjs darwin-arm64 target/release/moada
(cd dist/npm/cli-darwin-arm64 && npm pack --pack-destination /tmp/moada)
(cd packages/moada-router && npm pack --pack-destination /tmp/moada)
(cd packages/create-moada-router && npm pack --pack-destination /tmp/moada)
```

```bash
npx --package=/tmp/moada/create-moada-router-0.1.0.tgz create-moada-router my-app --no-install
```

作ったプロジェクトの `package.json` で、`moada-router` を `file:/tmp/moada/moada-router-0.1.0.tgz` に変え、バイナリは overrides で差し替えます（pnpm なら `"pnpm": { "overrides": ... }`）。

```json
"overrides": { "moada-router-darwin-arm64": "file:/tmp/moada/moada-router-darwin-arm64-0.1.0.tgz" }
```

そのあと `npm install`、`npm run build`、`npm start` で動きを確かめます。ほかの OS のバイナリは npm にまだないので、取得できずに飛ばされます（optional なのでエラーにはなりません）。

## 確認済みのこと

- macOS（Apple Silicon）で、npm と pnpm の両方について、作成、インストール、型生成、`tsc`、ビルド、起動まで
- 対話式の質問（矢印キーでの選択、y/n、Ctrl+C での中止）を擬似端末で
- 端末でない場合（CI など）と `NO_COLOR` では、アニメーションなしの表示になること

まだ確かめていないこと：GitHub Actions のワークフロー（git のリポジトリがまだないため）、Linux と Windows でのビルドと実行、yarn と bun。
