#!/usr/bin/env node
// OS ごとの npm パッケージ（moada-router-<OS>-*）を dist/npm/ に作る。
//   node scripts/npm-cli.mjs <target> <moada バイナリのパス>
//   例: node scripts/npm-cli.mjs darwin-arm64 target/release/moada
// target: darwin-arm64 / darwin-x64 / linux-arm64-gnu / linux-x64-gnu / win32-x64-msvc
import { chmodSync, copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const TARGETS = {
  "darwin-arm64": { os: "darwin", cpu: "arm64" },
  "darwin-x64": { os: "darwin", cpu: "x64" },
  "linux-arm64-gnu": { os: "linux", cpu: "arm64", libc: "glibc" },
  "linux-x64-gnu": { os: "linux", cpu: "x64", libc: "glibc" },
  "win32-x64-msvc": { os: "win32", cpu: "x64" },
};

const [target, binary] = process.argv.slice(2);
const t = TARGETS[target];
if (!t || !binary) {
  console.error(`使い方: node scripts/npm-cli.mjs <${Object.keys(TARGETS).join("|")}> <バイナリ>`);
  process.exit(1);
}
const { version } = JSON.parse(readFileSync(join(root, "packages/moada-router/package.json"), "utf8"));
const name = `moada-router-${target}`;
const out = join(root, "dist/npm", `cli-${target}`);
const exe = t.os === "win32" ? "moada.exe" : "moada";

rmSync(out, { recursive: true, force: true });
mkdirSync(join(out, "bin"), { recursive: true });
copyFileSync(binary, join(out, "bin", exe));
if (t.os !== "win32") chmodSync(join(out, "bin", exe), 0o755);
writeFileSync(
  join(out, "package.json"),
  JSON.stringify(
    {
      name,
      version,
      description: `MoadaRouter の moada コマンド（${target}）`,
      license: "MIT",
      repository: { type: "git", url: "git+https://github.com/Hal-93/moada-router.git" },
      os: [t.os],
      cpu: [t.cpu],
      ...(t.libc ? { libc: [t.libc] } : {}),
      files: ["bin"],
      preferUnplugged: true,
    },
    null,
    2,
  ) + "\n",
);
writeFileSync(join(out, "README.md"), `# ${name}\n\n[moada-router](https://www.npmjs.com/package/moada-router) が使う \`moada\` コマンドの ${target} 向けバイナリです。直接インストールする必要はありません。\n`);
console.log(`${name}@${version} → ${out}`);
