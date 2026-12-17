mod build;
mod env;
mod pool;
mod server;
mod typegen;

use anyhow::{Context, Result};
use std::path::PathBuf;

const USAGE: &str = "\
MoadaRouter

使い方:
  moada dev     [dir] [--host H] [--port P] [--workers N]   ビルドして起動し、変更を監視する
  moada build   [dir] [--target workers]                    build/ に本番用の成果物を出力する
                                                            （workers なら Cloudflare Workers 用の build/worker.js も作る）
  moada start   [dir] [--host H] [--port P] [--workers N]   build/ を配信する
  moada typegen [dir]                                       ルートの型（+types）だけを生成する

オプション:
  --host H      待ち受けるアドレス（既定 127.0.0.1。外から受けるなら 0.0.0.0）
  --port P      ポート（既定は環境変数 PORT、なければ 3000）
  --workers N   JS ワーカーの数（既定：macOS は高性能コア数、他は CPU 数）

環境変数:
  MOADA_JS_TIMEOUT_MS   JS が処理を返さないときに打ち切るまでの時間（既定 5000）
  MOADA_MAX_HEAP_MB     ワーカー 1 個あたりの JS のメモリ上限（既定 512）
  MOADA_HTTP_THREADS    HTTP を処理するスレッド数
  MOADA_V8_FLAGS        V8 に渡すフラグ
";

fn main() -> Result<()> {
    // 例: MOADA_V8_FLAGS="--prof --max-semi-space-size=16"（isolate を作る前に設定する必要がある）
    if let Ok(flags) = std::env::var("MOADA_V8_FLAGS") {
        let mut argv = vec![String::new()];
        argv.extend(flags.split_whitespace().map(String::from));
        let unknown = deno_core::v8_set_flags(argv);
        if unknown.len() > 1 {
            eprintln!("moada: 不明な V8 フラグ: {:?}", &unknown[1..]);
        }
    }

    let args: Vec<String> = std::env::args().skip(1).collect();
    let cmd = args.first().map(String::as_str).unwrap_or("help");

    let mut dir = PathBuf::from(".");
    let mut host = String::from("127.0.0.1");
    let mut port: Option<u16> = None;
    let mut workers: Option<usize> = None;
    let mut target = build::Target::Server;
    let mut it = args.iter().skip(1);
    while let Some(a) = it.next() {
        match a.as_str() {
            "--target" => {
                target = match it.next().context("--target の値がありません")?.as_str() {
                    "workers" | "cloudflare" => build::Target::Workers,
                    "server" => build::Target::Server,
                    other => anyhow::bail!("--target は server か workers です: {other}"),
                }
            }
            "--host" => host = it.next().context("--host の値がありません")?.clone(),
            "--port" => port = Some(it.next().context("--port の値がありません")?.parse().context("--port の値が数ではありません")?),
            "--workers" => workers = Some(it.next().context("--workers の値がありません")?.parse()?),
            other => dir = PathBuf::from(other),
        }
    }
    let workers = workers.unwrap_or_else(default_workers).max(1);
    let port = match port {
        Some(p) => p,
        None => match std::env::var("PORT") {
            Ok(v) => v.trim().parse().with_context(|| format!("環境変数 PORT の値が数ではありません: {v}"))?,
            Err(_) => 3000,
        },
    };

    match cmd {
        "build" | "start" | "dev" | "typegen" => {
            let dir = dir.canonicalize().with_context(|| format!("{} が見つかりません", dir.display()))?;
            match cmd {
                "build" => build::build_with(&dir, false, target),
                "typegen" => typegen::run(&dir),
                "start" => server::run(&dir, &host, port, workers, false),
                _ => {
                    build::build(&dir, true)?;
                    server::run(&dir, &host, port, workers, true)
                }
            }
        }
        _ => {
            print!("{USAGE}");
            Ok(())
        }
    }
}

/// 既定の JS ワーカー数。Apple Silicon では高効率コアで JS を動かすと遅く、
/// 高性能コアの数より増やしてもスループットが伸びないので、高性能コアの数にする
fn default_workers() -> usize {
    #[cfg(target_os = "macos")]
    if let Ok(out) = std::process::Command::new("sysctl").args(["-n", "hw.perflevel0.physicalcpu"]).output() {
        if let Ok(n) = String::from_utf8_lossy(&out.stdout).trim().parse::<usize>() {
            if n > 0 {
                return n;
            }
        }
    }
    std::thread::available_parallelism().map(|n| n.get()).unwrap_or(4)
}
