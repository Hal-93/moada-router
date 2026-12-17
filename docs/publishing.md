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

GitHub Actions（[`.github/workflows/release.yml`](../.github/workflows/release.yml)）で行います。リポジトリは https://github.com/Hal-93/moada-router です。

1. `packages/moada-router` と `packages/create-moada-router` の `version`、`optionalDependencies` の版、`Cargo.toml` の `version` を上げます
2. リポジトリの Secrets に `NPM_TOKEN` を登録します（初回だけ。下を参照）
3. `v0.1.2` のようなタグを push します（`git tag v0.1.2 && git push origin v0.1.2`）

ワークフローは 5 つの環境（macOS arm64 / x64、Linux x64 / arm64、Windows x64）で `cargo build --release` を行い、そのバイナリでサンプルアプリをビルドして起動できるかを確かめます。そのあと、バイナリのパッケージ、`moada-router`、`create-moada-router` の順に公開します。

- npm にすでにある版は飛ばすので、途中で失敗してもそのまま実行し直せます
- main への push と pull request では、公開せずにビルドして試すだけです
- Actions の画面から手動で実行し、publish を選ぶと、タグなしで公開できます

### NPM_TOKEN

npmjs.com の「Access Tokens」→「Generate New Token」で Granular Access Token を作ります。

- Permissions: Read and write
- Packages: `moada-router`、`create-moada-router`、`moada-router-*` の 5 つ（まだないパッケージを初めて公開するときは「All packages」）
- 「Bypass two-factor authentication」を有効にする（CI では二段階認証のコードを入力できないため）

トークンはリポジトリの Settings → Secrets and variables → Actions に `NPM_TOKEN` として登録します。`gh secret set NPM_TOKEN` でも登録できます。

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

そのあと `npm install`、`npm run build`、`npm start` で動きを確かめます。ほかの OS のバイナリは手元の tgz がないので飛ばされます（optional なのでエラーにはなりません）。

## 確認済みのこと

- macOS（Apple Silicon）で、npm と pnpm の両方について、作成、インストール、型生成、`tsc`、ビルド、起動まで
- 対話式の質問（矢印キーでの選択、y/n、Ctrl+C での中止）を擬似端末で
- 端末でない場合（CI など）と `NO_COLOR` では、アニメーションなしの表示になること

Linux と Windows は、GitHub Actions でビルドとサンプルアプリの起動を毎回確かめています。yarn と bun はまだ確かめていません。
