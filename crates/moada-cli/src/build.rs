//! `moada build`：ルートを探索し、サーバー用とクライアント用のエントリを生成して esbuild でバンドルする。
//!
//! 出力：
//!   build/server.js            V8 isolate に読み込むサーバーバンドル（IIFE）
//!   build/client/assets/*.js   ブラウザ用バンドル（ハッシュ付き）
//!   build/client/assets/*.css  app/app.css（Tailwind なら変換したもの）と、ルートから import した CSS
//!   build/client/**            public/ のコピー
//!   build/manifest.json        ルート定義とクライアントエントリの URL

use anyhow::{bail, Context, Result};
use moada_core::{discover_routes, Route};
use regex::Regex;
use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::LazyLock;
use std::time::Instant;

/// ブラウザに送ってよいエクスポート。`loader` / `action` とその依存はクライアントバンドルから除かれる。
const CLIENT_EXPORTS: &[&str] = &[
    "default",
    "ErrorBoundary",
    "HydrateFallback",
    "Layout",
    "meta",
    "links",
    "handle",
    "clientLoader",
    "clientAction",
    "shouldRevalidate",
];

#[derive(serde::Serialize, serde::Deserialize)]
pub struct Manifest {
    pub routes: Vec<Route>,
    pub entry: String,
    /// ページに読み込むスタイルシートの URL
    #[serde(default)]
    pub css: Vec<String>,
}

/// `dev` なら、ブラウザが再ビルドを検知して読み込み直すコードを入れる
pub fn build(root: &Path, dev: bool) -> Result<()> {
    build_with(root, dev, Target::Server)
}

/// 出力先の実行環境
#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Target {
    /// `moada start`（Rust のサーバー）で動かす
    Server,
    /// Cloudflare Workers でも動かす（build/worker.js と build/client/_headers を足す）
    Workers,
}

pub fn build_with(root: &Path, dev: bool, target: Target) -> Result<()> {
    let started = Instant::now();
    let app = root.join("app");
    let routes = discover_routes(&app)?;
    crate::typegen::generate(root, &routes)?;
    let esbuild = find_esbuild(root)?;

    let gen = root.join(".moada");
    let out = root.join("build");
    let assets = out.join("client/assets");
    fs::create_dir_all(&gen)?;
    if out.exists() {
        fs::remove_dir_all(&out)?;
    }
    fs::create_dir_all(&assets)?;

    // ---- クライアント ----
    let mut imports = String::from("import { hydrate } from \"moada-router/client\";\n");
    let mut modules = String::new();
    // ブラウザが通信を省けるよう、サーバーに loader / action があるかも渡す
    let mut client_routes = Vec::new();
    for (i, r) in routes.iter().enumerate() {
        let src = fs::read_to_string(app.join(&r.file))
            .with_context(|| format!("{} を読めません", r.file))?;
        let exports = scan_exports(&src);
        let mut entry = serde_json::to_value(r)?;
        entry["hasLoader"] = exports.contains("loader").into();
        entry["hasAction"] = exports.contains("action").into();
        client_routes.push(entry);
        let picked: Vec<&str> = CLIENT_EXPORTS.iter().copied().filter(|e| exports.contains(*e)).collect();
        let id = js_str(&r.id);
        if picked.is_empty() {
            modules.push_str(&format!("  {id}: {{}},\n"));
            continue;
        }
        let specs: Vec<String> = picked.iter().map(|e| format!("{e} as m{i}_{e}")).collect();
        imports.push_str(&format!("import {{ {} }} from {};\n", specs.join(", "), js_str(&format!("../app/{}", r.file))));
        let props: Vec<String> = picked.iter().map(|e| format!("{e}: m{i}_{e}")).collect();
        modules.push_str(&format!("  {id}: {{ {} }},\n", props.join(", ")));
    }
    // ---- CSS ----
    // サーバーとクライアントの両方のエントリに URL を書くので、JS より先に作る
    let mut css = Vec::new();
    if let Some(url) = global_css(root, &assets)? {
        css.push(url);
    }
    // ルートから import した CSS は、クライアントのバンドルと一緒に出力される（URL は後で足す）
    let css_slot = "__MOADA_CSS__";

    let client_entry = format!(
        "{imports}\nhydrate({{\n  dev: {dev},\n  css: {css_slot},\n  routes: {},\n  modules: {{\n{modules}  }},\n}});\n",
        serde_json::to_string(&client_routes)?
    );
    fs::write(gen.join("client-entry.tsx"), client_entry)?;

    let tmp_out = assets.join("app.js");
    run_esbuild(
        &esbuild,
        root,
        &[
            ".moada/client-entry.tsx",
            "--bundle",
            "--format=esm",
            "--minify",
            "--target=es2022",
            &format!("--outfile={}", tmp_out.display()),
        ],
    )?;
    // import された CSS は esbuild が app.css として書き出す
    let bundled_css = assets.join("app.css");
    if bundled_css.is_file() {
        let bytes = fs::read(&bundled_css)?;
        let name = format!("routes-{:08x}.css", fnv1a(&bytes) as u32);
        fs::rename(&bundled_css, assets.join(&name))?;
        css.push(format!("/assets/{name}"));
    }
    // CSS の URL が決まったので、クライアントのバンドルに書き込む
    let js = fs::read_to_string(&tmp_out)?.replace(css_slot, &serde_json::to_string(&css)?);
    fs::write(&tmp_out, js)?;
    let bytes = fs::read(&tmp_out)?;
    let name = format!("app-{:08x}.js", fnv1a(&bytes) as u32);
    fs::rename(&tmp_out, assets.join(&name))?;
    let entry = format!("/assets/{name}");

    // ---- サーバー ----
    let mut server = String::from("import { createRequestHandler } from \"moada-router/server\";\n");
    let mut mods = String::new();
    for (i, r) in routes.iter().enumerate() {
        server.push_str(&format!("import * as m{i} from {};\n", js_str(&format!("../app/{}", r.file))));
        mods.push_str(&format!("  {}: m{i},\n", js_str(&r.id)));
    }
    server.push_str(&format!(
        "\nglobalThis.__moada_handle = createRequestHandler({{\n  dev: {dev},\n  routes: {},\n  entry: {},\n  css: {},\n  modules: {{\n{mods}  }},\n}});\n",
        serde_json::to_string(&routes)?,
        js_str(&entry),
        serde_json::to_string(&css)?,
    ));
    // Workers 用の入口も、ルートの import は同じものを使う
    let worker_entry = server.replace("import { createRequestHandler } from \"moada-router/server\";\n", "import { createWorkerHandler } from \"moada-router/workers\";\n");
    fs::write(gen.join("server-entry.tsx"), server)?;
    run_esbuild(
        &esbuild,
        root,
        &[
            ".moada/server-entry.tsx",
            "--bundle",
            "--format=iife",
            "--minify-syntax",
            "--minify-whitespace",
            "--target=es2022",
            // react-dom/server.node が require する Node の組み込みモジュールを差し替える
            "--alias:util=moada-router/shims/util",
            "--alias:async_hooks=moada-router/shims/async_hooks",
            "--alias:crypto=moada-router/shims/crypto",
            "--alias:stream=moada-router/shims/stream",
            "--inject:moada-router/shims/buffer",
            // CSS はクライアント側で出力するので、サーバーでは読み捨てる
            "--loader:.css=empty",
            &format!("--outfile={}", out.join("server.js").display()),
        ],
    )?;

    // ---- Cloudflare Workers ----
    if target == Target::Workers {
        let entry_js = worker_entry.replace("globalThis.__moada_handle = createRequestHandler(", "export default createWorkerHandler(");
        fs::write(gen.join("worker-entry.tsx"), entry_js)?;
        run_esbuild(
            &esbuild,
            root,
            &[
                ".moada/worker-entry.tsx",
                "--bundle",
                "--format=esm",
                "--minify",
                "--target=es2022",
                "--alias:util=moada-router/shims/util",
                "--alias:async_hooks=moada-router/shims/async_hooks",
                "--alias:crypto=moada-router/shims/crypto",
                "--alias:stream=moada-router/shims/stream",
                "--inject:moada-router/shims/buffer",
                "--loader:.css=empty",
                &format!("--outfile={}", out.join("worker.js").display()),
            ],
        )?;
    }

    // ---- public/ とマニフェスト ----
    let public = root.join("public");
    if public.is_dir() {
        copy_dir(&public, &out.join("client"))?;
    }
    if target == Target::Workers {
        // Workers Static Assets が読むヘッダーの指定。ハッシュ付きのファイルは 1 年間キャッシュさせる
        fs::write(out.join("client/_headers"), "/assets/*\n  Cache-Control: public, max-age=31536000, immutable\n")?;
    }
    let manifest = Manifest { routes, entry, css };
    fs::write(out.join("manifest.json"), serde_json::to_string_pretty(&manifest)?)?;

    println!(
        "moada build: {} ルート、{:.0} ms",
        manifest.routes.len(),
        started.elapsed().as_secs_f64() * 1000.0
    );
    Ok(())
}

/// `app/app.css` をサイト全体のスタイルシートとして出力する。
/// `@import "tailwindcss"` を含み、Tailwind CLI（`@tailwindcss/cli`）があれば変換する
fn global_css(root: &Path, assets: &Path) -> Result<Option<String>> {
    let src = root.join("app/app.css");
    if !src.is_file() {
        return Ok(None);
    }
    let text = fs::read_to_string(&src)?;
    let tmp = assets.join("global.css");
    if text.contains("tailwindcss") {
        let cli = find_bin(root, "tailwindcss")
            .context("app/app.css が Tailwind を使っていますが、Tailwind CLI がありません。`npm install -D tailwindcss @tailwindcss/cli` を実行してください")?;
        let out = Command::new(&cli)
            .current_dir(root)
            .args(["-i", "app/app.css", "-o"])
            .arg(&tmp)
            .arg("--minify")
            .output()
            .with_context(|| format!("{} を実行できません", cli.display()))?;
        if !out.status.success() {
            bail!("Tailwind CLI が失敗しました:\n{}", String::from_utf8_lossy(&out.stderr));
        }
    } else {
        fs::copy(&src, &tmp)?;
    }
    let bytes = fs::read(&tmp)?;
    let name = format!("app-{:08x}.css", fnv1a(&bytes) as u32);
    fs::rename(&tmp, assets.join(&name))?;
    Ok(Some(format!("/assets/{name}")))
}

fn run_esbuild(esbuild: &Path, root: &Path, args: &[&str]) -> Result<()> {
    let status = Command::new(esbuild)
        .current_dir(root)
        .args(args)
        .args([
            "--platform=browser",
            "--jsx=automatic",
            "--define:process.env.NODE_ENV=\"production\"",
            "--log-level=warning",
        ])
        .status()
        .with_context(|| format!("{} を実行できません", esbuild.display()))?;
    if !status.success() {
        bail!("esbuild が失敗しました（{status}）");
    }
    Ok(())
}

fn find_esbuild(root: &Path) -> Result<PathBuf> {
    find_bin(root, "esbuild").context("esbuild が見つかりません。`npm install -D esbuild` を実行してください")
}

/// アプリかその上のフォルダの node_modules/.bin からコマンドを探す。
/// Windows の .bin にあるのはシェルスクリプトなので、実行できる .cmd のほうを使う
fn find_bin(root: &Path, name: &str) -> Option<PathBuf> {
    let file = if cfg!(windows) { format!("{name}.cmd") } else { name.to_string() };
    root.ancestors().map(|d| d.join("node_modules").join(".bin").join(&file)).find(|p| p.is_file())
}

/// ルートモジュールのエクスポート名をざっくり取り出す（コメント内は考慮しない）。
fn scan_exports(src: &str) -> HashSet<String> {
    static DECL: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(r"export\s+(?:async\s+)?(?:function\s*\*?|const|let|var|class)\s*([A-Za-z_$][\w$]*)").unwrap()
    });
    static DEFAULT: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"export\s+default\b").unwrap());
    static LIST: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"export\s*\{([^}]*)\}").unwrap());

    let mut out: HashSet<String> = DECL.captures_iter(src).map(|c| c[1].to_string()).collect();
    if DEFAULT.is_match(src) {
        out.insert("default".into());
    }
    for c in LIST.captures_iter(src) {
        for item in c[1].split(',') {
            let name = item.split_whitespace().last().unwrap_or("");
            if !name.is_empty() {
                out.insert(name.to_string());
            }
        }
    }
    out
}

fn js_str(s: &str) -> String {
    serde_json::to_string(s).expect("文字列は必ずシリアライズできる")
}

fn fnv1a(bytes: &[u8]) -> u64 {
    bytes.iter().fold(0xcbf29ce484222325u64, |h, b| (h ^ *b as u64).wrapping_mul(0x100000001b3))
}

fn copy_dir(from: &Path, to: &Path) -> Result<()> {
    fs::create_dir_all(to)?;
    for entry in fs::read_dir(from)? {
        let entry = entry?;
        let target = to.join(entry.file_name());
        if entry.file_type()?.is_dir() {
            copy_dir(&entry.path(), &target)?;
        } else {
            fs::copy(entry.path(), target)?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scans_exports() {
        let src = r#"
            import { x } from "y";
            export async function loader() {}
            export const meta = () => [];
            export function ErrorBoundary() {}
            export default function Page() {}
            export { a as Layout, links };
            export type Foo = string;
        "#;
        let e = scan_exports(src);
        for name in ["loader", "meta", "ErrorBoundary", "default", "Layout", "links"] {
            assert!(e.contains(name), "{name}");
        }
        assert!(!e.contains("Foo"));
    }
}
