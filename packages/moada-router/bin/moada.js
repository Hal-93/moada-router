#!/usr/bin/env node
// `moada` コマンドの入口。OS と CPU に合ったビルド済みバイナリ（optionalDependencies）を探して起動する。
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const here = dirname(fileURLToPath(import.meta.url));
const exe = process.platform === "win32" ? "moada.exe" : "moada";

/** バイナリを入れたパッケージ名（scripts/npm-cli.mjs と合わせる） */
export const PLATFORMS = {
  "darwin-arm64": "moada-router-darwin-arm64",
  "darwin-x64": "moada-router-darwin-x64",
  "linux-arm64": "moada-router-linux-arm64-gnu",
  "linux-x64": "moada-router-linux-x64-gnu",
  "win32-x64": "moada-router-win32-x64-msvc",
};

function findBinary() {
  // 1. 明示的な指定
  if (process.env.MOADA_BINARY) return process.env.MOADA_BINARY;
  // 2. OS ごとのパッケージ
  const key = `${process.platform}-${process.arch}`;
  const pkg = PLATFORMS[key];
  if (pkg) {
    try {
      return require.resolve(`${pkg}/bin/${exe}`);
    } catch {
      // 入っていない
    }
  }
  // 3. このリポジトリの中で開発しているとき（cargo build --release の成果物）
  const local = join(here, "../../../target/release", exe);
  if (existsSync(local)) return local;

  const supported = Object.keys(PLATFORMS).join(", ");
  console.error(
    pkg
      ? `moada: ${pkg} が見つかりません。optionalDependencies を入れずにインストールした可能性があります。\n` +
          `       もう一度インストールしてください（npm なら --omit=optional を付けない、pnpm なら --no-optional を付けない）。`
      : `moada: この環境（${key}）向けのバイナリはまだありません。対応: ${supported}\n` +
          `       ソースからビルドしたバイナリを MOADA_BINARY で指定することもできます。`,
  );
  process.exit(1);
}

const child = spawn(findBinary(), process.argv.slice(2), { stdio: "inherit" });
for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"]) {
  process.on(sig, () => child.kill(sig));
}
child.on("error", (e) => {
  console.error(`moada: 起動できません: ${e.message}`);
  process.exit(1);
});
child.on("exit", (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  else process.exit(code ?? 1);
});
