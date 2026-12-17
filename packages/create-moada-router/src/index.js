#!/usr/bin/env node
// npx create-moada-router [フォルダ] で、MoadaRouter のアプリを作る
import { spawn, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import * as ui from "./ui.js";

const { bold, dim, gray, green, red, yellow, cyan, accent, gradient, S } = ui;
const here = dirname(fileURLToPath(import.meta.url));
const pkgRoot = join(here, "..");
const { version } = JSON.parse(readFileSync(join(pkgRoot, "package.json"), "utf8"));

const TEMPLATES = [
  { value: "tailwind", label: "Tailwind CSS", hint: "おすすめ・Tailwind v4 とサンプルページ付き" },
  { value: "minimal", label: "Minimal", hint: "素の CSS だけの最小構成" },
];

const DEPLOYS = [
  { value: "server", label: "Rust のサーバー", hint: "moada start・VPS や Docker で動かす" },
  { value: "workers", label: "Cloudflare Workers", hint: "wrangler で公開する・サーバーの管理が要らない" },
];

/** wrangler.jsonc の compatibility_date（wrangler が知っている日付にしておく） */
const COMPAT_DATE = "2026-12-01";

const TIPS = [
  "MoadaRouter は CPU コアの数だけ V8 isolate を並べて、SSR を並列に動かします",
  "loader が返した Date や Map は、型を保ったままブラウザに届きます",
  "1 台のマシンで、毎秒 5 万ページを SSR で返せました",
  "画面遷移では、変わったルートの loader だけを呼びます。呼ぶものがなければ通信しません",
  "await しない Promise を loader から返すと、HTML を先に送ってあとから流し込みます",
  "本番サーバーに Node.js は要りません。moada は 1 つの実行ファイルです",
  "import type { Route } from \"./+types/...\" で、loaderData に型が付きます",
  "<Link prefetch=\"intent\"> は、ホバーした瞬間に次のページのデータを取りにいきます",
];

const HELP = `
${bold("create-moada-router")} ${gray("v" + version)}

MoadaRouter のアプリを作ります。

${bold("使い方")}
  npm create moada-router@latest [フォルダ] [オプション]
  pnpm create moada-router [フォルダ] [オプション]
  npx create-moada-router [フォルダ] [オプション]

${bold("オプション")}
  -t, --template <名前>   tailwind（既定）または minimal
      --deploy <先>       server（既定・moada start）または workers（Cloudflare Workers）
      --pm <名前>         npm / pnpm / yarn / bun（既定：起動に使ったもの）
      --no-install        依存パッケージを入れない
      --no-git            git リポジトリを作らない
  -y, --yes               質問せずに既定値で作る
  -h, --help              このヘルプを表示する
  -v, --version           バージョンを表示する

アニメーションを止めるには MOADA_NO_ANIMATION=1、色を消すには NO_COLOR=1 を付けます。
`;

function parseArgs(argv) {
  const o = { dir: undefined, template: undefined, deploy: undefined, pm: undefined, install: undefined, git: undefined, yes: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const val = () => {
      const v = argv[++i];
      if (!v) fail(`${a} に値がありません`);
      return v;
    };
    if (a === "-h" || a === "--help") o.help = true;
    else if (a === "-v" || a === "--version") o.version = true;
    else if (a === "-y" || a === "--yes") o.yes = true;
    else if (a === "-t" || a === "--template") o.template = val();
    else if (a.startsWith("--template=")) o.template = a.slice(11);
    else if (a === "--deploy") o.deploy = val();
    else if (a.startsWith("--deploy=")) o.deploy = a.slice(9);
    else if (a === "--pm") o.pm = val();
    else if (a.startsWith("--pm=")) o.pm = a.slice(5);
    else if (a === "--install") o.install = true;
    else if (a === "--no-install") o.install = false;
    else if (a === "--git") o.git = true;
    else if (a === "--no-git") o.git = false;
    else if (a.startsWith("-")) fail(`知らないオプションです: ${a}（--help で一覧を表示します）`);
    else if (!o.dir) o.dir = a;
    else fail(`フォルダは 1 つだけ指定できます: ${a}`);
  }
  if (o.template && !TEMPLATES.some((t) => t.value === o.template)) {
    fail(`テンプレート「${o.template}」はありません。${TEMPLATES.map((t) => t.value).join(" / ")} から選んでください`);
  }
  if (o.deploy && !DEPLOYS.some((d) => d.value === o.deploy)) {
    fail(`--deploy には ${DEPLOYS.map((d) => d.value).join(" / ")} を指定してください`);
  }
  if (o.pm && !["npm", "pnpm", "yarn", "bun"].includes(o.pm)) fail(`--pm には npm / pnpm / yarn / bun を指定してください`);
  return o;
}

function fail(msg) {
  console.error(`\n${red(S.error)}  ${msg}\n`);
  process.exit(1);
}

/** npm_config_user_agent（例：pnpm/10.0.0 npm/? node/v22 darwin arm64）から、起動に使ったパッケージマネージャーを知る */
function detectPm() {
  const ua = process.env.npm_config_user_agent ?? "";
  for (const pm of ["pnpm", "yarn", "bun"]) if (ua.startsWith(pm)) return pm;
  return "npm";
}

const runCmd = (pm) => (pm === "npm" ? "npm run" : pm);

function validateDir(name) {
  if (!name.trim()) return "名前を入力してください";
  if (/[<>:"|?*\\]/.test(name)) return "使えない文字が入っています";
  const target = resolve(name);
  if (existsSync(target)) {
    if (!statSync(target).isDirectory()) return "同じ名前のファイルがあります";
    const rest = readdirSync(target).filter((f) => f !== ".git" && f !== ".DS_Store");
    if (rest.length) return `「${name}」は空ではありません。別の名前にしてください`;
  }
}

/** フォルダ名から npm のパッケージ名を作る */
function toPackageName(dir) {
  return (
    basename(resolve(dir))
      .toLowerCase()
      .replace(/\s+/g, "-")
      .replace(/^[._]/, "")
      .replace(/[^a-z0-9-~._]+/g, "-")
      .replace(/^-+|-+$/g, "") || "moada-app"
  );
}

function hasCommand(cmd) {
  return spawnSync(cmd, ["--version"], { stdio: "ignore", shell: process.platform === "win32" }).status === 0;
}

// ---------- ファイルの用意 ----------

function writeProject({ dir, name, template, deploy, pm }) {
  const templates = join(pkgRoot, "templates");
  cpSync(join(templates, "base"), dir, { recursive: true });
  cpSync(join(templates, template), dir, { recursive: true });
  const workers = deploy === "workers";
  if (workers) cpSync(join(templates, "workers"), dir, { recursive: true });
  // npm は公開時に .gitignore を消すので、_gitignore という名前で持っておく
  renameSync(join(dir, "_gitignore"), join(dir, ".gitignore"));

  const files = [];
  const walk = (d) => {
    for (const f of readdirSync(d)) {
      const p = join(d, f);
      if (statSync(p).isDirectory()) walk(p);
      else files.push(p);
    }
  };
  walk(dir);
  for (const f of files) {
    if (!/\.(tsx?|md|jsonc?|css)$/.test(f)) continue;
    let s = readFileSync(f, "utf8");
    if (!s.includes("{{")) continue;
    // README の Workers の節は、Workers を選んだときだけ残す
    s = s.replace(/<!-- workers -->\n?([\s\S]*?)<!-- \/workers -->\n?/g, workers ? "$1" : "");
    s = s.replace(/<!-- server -->\n?([\s\S]*?)<!-- \/server -->\n?/g, workers ? "" : "$1");
    writeFileSync(f, s.replaceAll("{{name}}", name).replaceAll("{{run}}", runCmd(pm)).replaceAll("{{compat_date}}", COMPAT_DATE));
  }

  const tailwind = template === "tailwind";
  const pkg = {
    name,
    private: true,
    type: "module",
    scripts: {
      // サンプルの一覧はメモリに置くので、開発中はワーカーを 1 つにして中身がそろって見えるようにする
      dev: "moada dev --workers 1",
      build: "moada build",
      start: "moada start",
      ...(workers
        ? {
            "build:workers": "moada build --target workers",
            preview: "moada build --target workers && wrangler dev",
            deploy: "moada build --target workers && wrangler deploy",
          }
        : {}),
      typecheck: "moada typegen && tsc",
    },
    dependencies: {
      "moada-router": `^${version}`,
      react: "^19.2.0",
      "react-dom": "^19.2.0",
    },
    devDependencies: {
      ...(tailwind ? { "@tailwindcss/cli": "^4.1.0" } : {}),
      "@types/react": "^19.2.0",
      "@types/react-dom": "^19.2.0",
      esbuild: "^0.28.0",
      ...(tailwind ? { tailwindcss: "^4.1.0" } : {}),
      typescript: "^7.0.0",
      ...(workers ? { wrangler: "^4.175.0" } : {}),
    },
  };
  writeFileSync(join(dir, "package.json"), JSON.stringify(pkg, null, 2) + "\n");
  return files.map((f) => relative(dir, f)).concat("package.json").sort();
}

/** パッケージマネージャーを動かし、出力の最後の行を進行中の表示に流す */
function run(cmd, args, cwd, onLine) {
  return new Promise((res, rej) => {
    const child = spawn(cmd, args, {
      cwd,
      shell: process.platform === "win32",
      env: { ...process.env, FORCE_COLOR: "0", NO_COLOR: "1", npm_config_fund: "false", npm_config_audit: "false" },
    });
    let log = "";
    const take = (b) => {
      const s = b.toString();
      log += s;
      const last = s.split(/\r?\n/).map((l) => ui.stripAnsi(l).trim()).filter(Boolean).at(-1);
      if (last) onLine?.(last.length > 70 ? last.slice(0, 69) + "…" : last);
    };
    child.stdout.on("data", take);
    child.stderr.on("data", take);
    child.on("error", rej);
    child.on("close", (code) => (code === 0 ? res(log) : rej(Object.assign(new Error(`${cmd} ${args.join(" ")} が失敗しました（${code}）`), { log }))));
  });
}

// ---------- 本体 ----------

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.version) return console.log(version);
  if (opts.help) return console.log(HELP);

  const interactive = process.stdin.isTTY && process.stdout.isTTY && !opts.yes;
  await ui.banner({ version, tagline: "書き慣れた React のまま、Rust の速さを。" });

  const pm = opts.pm ?? detectPm();
  let dir = opts.dir;
  let template = opts.template;
  let deploy = opts.deploy;
  let install = opts.install;
  let git = opts.git;

  try {
    if (dir) {
      const err = validateDir(dir);
      if (err) fail(err);
    } else if (interactive) {
      dir = await ui.text({ title: "プロジェクトのフォルダ名は？", placeholder: "my-moada-app", validate: validateDir });
    } else {
      dir = "my-moada-app";
      const err = validateDir(dir);
      if (err) fail(err);
    }
    template ??= interactive
      ? await ui.select({ title: "テンプレートを選んでください", options: TEMPLATES })
      : "tailwind";
    deploy ??= interactive ? await ui.select({ title: "どこで動かしますか？", options: DEPLOYS }) : "server";
    install ??= interactive ? await ui.confirm({ title: `依存パッケージを ${bold(pm)} で入れますか？` }) : true;
    const gitAvailable = hasCommand("git");
    git ??= gitAvailable && (interactive ? await ui.confirm({ title: "git リポジトリを作りますか？" }) : true);
    if (git && !gitAvailable) git = false;
  } catch (e) {
    if (e instanceof ui.CancelError) {
      console.log(`${S.end}  ${gray("キャンセルしました。またいつでもどうぞ 👋")}\n`);
      process.exit(130);
    }
    throw e;
  }

  const target = resolve(dir);
  const name = toPackageName(dir);
  mkdirSync(target, { recursive: true });

  // 1. ファイルを置く
  await ui.task(
    "テンプレートを展開しています",
    async (detail) => {
      const files = writeProject({ dir: target, name, template, deploy, pm });
      if (ui.animated) {
        // 置いたファイルを順に流して見せる
        for (const f of files) {
          detail(`+ ${f}`);
          await ui.sleep(45);
        }
      }
      return files;
    },
    {
      done: (files) =>
        `${files.length} 個のファイルを用意しました ${gray(`(${TEMPLATES.find((t) => t.value === template).label}・${DEPLOYS.find((d) => d.value === deploy).label})`)}`,
    },
  );

  // 2. 依存パッケージ
  let installed = false;
  if (install) {
    try {
      await ui.task(`${pm} install を実行しています`, (detail) => run(pm, ["install"], target, detail), {
        tips: TIPS,
        done: () => `依存パッケージを入れました ${gray(`(${pm})`)}`,
      });
      installed = true;
    } catch (e) {
      const tail = String(e.log ?? e.message).trim().split("\n").slice(-12);
      console.log(tail.map((l) => `${ui.bar}  ${gray(l)}`).join("\n"));
      console.log(`${yellow(S.bar)}  ${yellow("インストールに失敗しました。あとで")} ${cyan(`cd ${dir} && ${pm} install`)} ${yellow("を実行してください")}`);
    }
  }

  // 3. ルートの型を作る（エディタですぐ型が効くように）
  if (installed) {
    const bin = join(target, "node_modules", ".bin", process.platform === "win32" ? "moada.cmd" : "moada");
    try {
      await ui.task("ルートの型を生成しています", () => run(bin, ["typegen"], target), { done: () => "ルートの型を生成しました" });
    } catch {
      console.log(`${yellow(S.bar)}  ${gray("型の生成は飛ばしました（初回の")} ${cyan(`${runCmd(pm)} dev`)} ${gray("で作られます）")}`);
    }
  }

  // 4. git
  if (git) {
    try {
      await ui.task("git リポジトリを作っています", async () => {
        await run("git", ["init", "-q"], target);
        await run("git", ["add", "-A"], target);
        // 名前とメールが設定されていなければコミットは飛ばす
        await run("git", ["commit", "-q", "-m", "create-moada-router で作成"], target).catch(() => {});
      }, { done: () => "git リポジトリを作りました" });
    } catch {
      console.log(`${yellow(S.bar)}  ${gray("git リポジトリは作れませんでした")}`);
    }
  }

  // 5. お祝い
  await ui.confetti();
  const rel = relative(process.cwd(), target) || ".";
  const steps = [
    ...(rel !== "." ? [`${gray("$")} ${cyan(`cd ${rel.includes(" ") ? JSON.stringify(rel) : rel}`)}`] : []),
    ...(installed ? [] : [`${gray("$")} ${cyan(`${pm} install`)}`]),
    `${gray("$")} ${cyan(`${runCmd(pm)} dev`)}   ${gray("→")} ${ui.underline("http://localhost:3000")}`,
    ...(deploy === "workers" ? [`${gray("$")} ${cyan(`${runCmd(pm)} deploy`)}   ${gray("→ Cloudflare Workers に公開")}`] : []),
  ];
  console.log();
  for (const l of ui.box([
    bold(gradient(`✨ ${name} の準備ができました！`, { span: 0.7 })),
    "",
    ...steps,
    "",
    gray("使い方は ") + dim(`${rel === "." ? "" : rel + "/"}README.md`) + gray(" にあります"),
  ])) {
    console.log("  " + l);
    if (ui.animated) await ui.sleep(30);
  }
  console.log(`\n  ${dim("Happy hacking!")} ${accent("⚡")}\n`);
}

main().catch((e) => {
  ui.showCursor();
  console.error(`\n${red(S.error)}  ${e?.message ?? e}\n`);
  process.exit(1);
});
