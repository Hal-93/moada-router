//! HTTP サーバー。静的アセットは Rust が直接返し、それ以外はルートマッチ後に JS ワーカーへ渡す。
//!
//!   GET  /assets/*                 ビルド済みアセット（メモリから配信）
//!   GET  /__moada/data?path=...    クライアント遷移用：マッチ結果と loader データ（JSON）
//!   POST /__moada/action?path=...  クライアントからの送信：action 実行後の状態（JSON）
//!   GET  /__moada/events           dev モードのみ：再ビルドを知らせる（Server-Sent Events）
//!   その他                          ドキュメント（ストリーミング SSR した HTML）。POST はフォームの送信として扱う

use crate::build::{self, Manifest};
use crate::pool::{Pool, PoolOptions};
use anyhow::{Context, Result};
use axum::body::{to_bytes, Body, Bytes};
use axum::extract::{Request, State};
use axum::http::{header, HeaderName, HeaderValue, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::Router;
use moada_core::{RouteMatch, RouteTree};
use tokio_stream::wrappers::UnboundedReceiverStream;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, RwLock};
use std::time::{Duration, SystemTime};

/// リクエスト本文の上限（ファイルのアップロードを含む）
const MAX_BODY: usize = 16 << 20;

struct App {
    tree: RouteTree,
    pool: Pool,
    assets: HashMap<String, (Bytes, &'static str)>,
}

struct Ctx {
    app: RwLock<Arc<App>>,
    /// dev モードで再ビルドするたびに値が増える
    reload: Option<tokio::sync::watch::Sender<u64>>,
    /// dev モードなら内部エラーの詳細を応答に含める
    dev: bool,
}

type Shared = Arc<Ctx>;

pub fn run(root: &Path, host: &str, port: u16, workers: usize, dev: bool) -> Result<()> {
    // HTTP 側の仕事は軽いので、スレッドを増やしすぎると JS ワーカーと CPU を奪い合う
    let http_threads = std::env::var("MOADA_HTTP_THREADS")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or_else(|| default_http_threads(workers));
    let rt = tokio::runtime::Builder::new_multi_thread()
        .worker_threads(http_threads)
        .enable_all()
        .build()?;
    rt.block_on(async move {
        let app = Arc::new(load_app(root, workers)?);
        let shared: Shared = Arc::new(Ctx {
            app: RwLock::new(app),
            reload: dev.then(|| tokio::sync::watch::channel(0u64).0),
            dev,
        });
        if dev {
            tokio::spawn(watch(root.to_path_buf(), workers, shared.clone()));
        }
        let router = Router::new().fallback(handle).with_state(shared);
        let listener = tokio::net::TcpListener::bind((host, port))
            .await
            .with_context(|| format!("{host}:{port} で待ち受けられません"))?;
        let shown = if host == "0.0.0.0" || host == "::" || host == "127.0.0.1" { "localhost" } else { host };
        let shown = if shown.contains(':') { format!("[{shown}]") } else { shown.to_string() };
        let all = if host == "0.0.0.0" || host == "::" { "、すべてのネットワークで待ち受け" } else { "" };
        println!(
            "MoadaRouter: http://{shown}:{port}  (JS ワーカー {workers} 個{}{all})",
            if dev { "、dev モード" } else { "" }
        );
        axum::serve(listener, router).await?;
        Ok(())
    })
}

fn default_http_threads(workers: usize) -> usize {
    workers.div_ceil(2).clamp(1, 8)
}

fn load_app(root: &Path, workers: usize) -> Result<App> {
    let out = root.join("build");
    let manifest: Manifest = serde_json::from_str(
        &std::fs::read_to_string(out.join("manifest.json"))
            .context("build/manifest.json がありません。先に `moada build` を実行してください")?,
    )?;
    let bundle = std::fs::read_to_string(out.join("server.js"))?;
    let env = Arc::new(crate::env::load(root));
    let mut assets = HashMap::new();
    collect_assets(&out.join("client"), &out.join("client"), &mut assets)?;
    Ok(App {
        tree: RouteTree::new(manifest.routes),
        pool: Pool::new(workers, Arc::new(bundle), PoolOptions::from_env(env))?,
        assets,
    })
}

fn collect_assets(base: &Path, dir: &Path, out: &mut HashMap<String, (Bytes, &'static str)>) -> Result<()> {
    if !dir.is_dir() {
        return Ok(());
    }
    for entry in std::fs::read_dir(dir)? {
        let path = entry?.path();
        if path.is_dir() {
            collect_assets(base, &path, out)?;
            continue;
        }
        let rel = path.strip_prefix(base)?.to_string_lossy().replace('\\', "/");
        let ct = match path.extension().and_then(|e| e.to_str()).unwrap_or("") {
            "js" | "mjs" => "text/javascript; charset=utf-8",
            "css" => "text/css; charset=utf-8",
            "html" => "text/html; charset=utf-8",
            "json" => "application/json",
            "svg" => "image/svg+xml",
            "png" => "image/png",
            "jpg" | "jpeg" => "image/jpeg",
            "webp" => "image/webp",
            "ico" => "image/x-icon",
            "woff2" => "font/woff2",
            "txt" => "text/plain; charset=utf-8",
            _ => "application/octet-stream",
        };
        out.insert(format!("/{rel}"), (Bytes::from(std::fs::read(&path)?), ct));
    }
    Ok(())
}

async fn handle(State(shared): State<Shared>, req: Request) -> Response {
    if req.uri().path() == "/__moada/events" {
        if let Some(reload) = &shared.reload {
            return events(reload.subscribe());
        }
    }
    let app = shared.app.read().expect("lock").clone();
    match handle_inner(&app, req).await {
        Ok(res) => res,
        Err(e) => {
            eprintln!("moada: {e:#}");
            // 本番では内部の事情（パスやエラーの中身）を外に見せない
            let body = if shared.dev { format!("MoadaRouter 内部エラー: {e:#}") } else { "Internal Server Error".to_string() };
            (StatusCode::INTERNAL_SERVER_ERROR, body).into_response()
        }
    }
}

async fn handle_inner(app: &App, req: Request) -> Result<Response> {
    let path = req.uri().path();

    if let Some((bytes, ct)) = app.assets.get(path) {
        let cache = if path.starts_with("/assets/") { "public, max-age=31536000, immutable" } else { "public, max-age=3600" };
        return Ok(([(header::CONTENT_TYPE, *ct), (header::CACHE_CONTROL, cache)], bytes.clone()).into_response());
    }

    let (kind, target) = match path {
        "/__moada/data" | "/__moada/action" => {
            let target = req
                .uri()
                .query()
                .and_then(|q| query_param(q, "path"))
                .unwrap_or_else(|| "/".to_string());
            (if path == "/__moada/data" { "data" } else { "action" }, target)
        }
        _ => ("document", req.uri().path_and_query().map(|p| p.as_str()).unwrap_or("/").to_string()),
    };
    if !target.starts_with('/') || target.starts_with("//") {
        return Ok((StatusCode::BAD_REQUEST, "Bad Request").into_response());
    }

    let pathname = target.split(['?', '#']).next().unwrap_or("/");
    let (matches, not_found) = match app.tree.match_path(pathname) {
        Some(m) => (m, false),
        None => (
            vec![RouteMatch { route_id: "root".into(), params: Default::default(), pathname: "/".into() }],
            true,
        ),
    };

    let host = req
        .headers()
        .get(header::HOST)
        .and_then(|h| h.to_str().ok())
        .unwrap_or("localhost")
        .to_string();
    let method = req.method().as_str().to_string();
    let headers: Vec<(&str, &str)> = req
        .headers()
        .iter()
        .filter_map(|(k, v)| Some((k.as_str(), v.to_str().ok()?)))
        .collect();
    let payload = serde_json::json!({
        "kind": kind,
        "method": method,
        "url": format!("http://{host}{target}"),
        "headers": headers,
        "matches": matches,
        "notFound": not_found,
    });
    let Ok(body) = to_bytes(req.into_body(), MAX_BODY).await else {
        return Ok((StatusCode::PAYLOAD_TOO_LARGE, "Payload Too Large").into_response());
    };

    let (head, body) = app.pool.call(payload.to_string(), body).await?;
    // JS が書いた断片を、そのまま HTTP のチャンクとして流す
    let mut res = Response::new(Body::from_stream(UnboundedReceiverStream::new(body)));
    *res.status_mut() = StatusCode::from_u16(head.status)?;
    for (k, v) in head.headers {
        res.headers_mut().append(HeaderName::try_from(k)?, HeaderValue::try_from(v)?);
    }
    Ok(res)
}

/// 再ビルドのたびに `data: reload` を送る。接続が切れたことに気づけるよう、15 秒ごとにコメントを送る
fn events(mut rx: tokio::sync::watch::Receiver<u64>) -> Response {
    let (tx, body) = tokio::sync::mpsc::unbounded_channel::<Result<Bytes, std::io::Error>>();
    tokio::spawn(async move {
        if tx.send(Ok(Bytes::from_static(b": ok\n\n"))).is_err() {
            return;
        }
        loop {
            let msg: &'static [u8] = tokio::select! {
                r = rx.changed() => {
                    if r.is_err() { return; }
                    b"data: reload\n\n"
                }
                _ = tokio::time::sleep(Duration::from_secs(15)) => b": ping\n\n",
            };
            if tx.send(Ok(Bytes::from_static(msg))).is_err() {
                return;
            }
        }
    });
    (
        [(header::CONTENT_TYPE, "text/event-stream"), (header::CACHE_CONTROL, "no-cache")],
        Body::from_stream(UnboundedReceiverStream::new(body)),
    )
        .into_response()
}

fn query_param(query: &str, key: &str) -> Option<String> {
    query.split('&').find_map(|pair| {
        let (k, v) = pair.split_once('=').unwrap_or((pair, ""));
        (k == key).then(|| url_decode(v))
    })
}

fn url_decode(s: &str) -> String {
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        match bytes[i] {
            b'+' => out.push(b' '),
            b'%' if i + 2 < bytes.len() => {
                match u8::from_str_radix(&s[i + 1..i + 3], 16) {
                    Ok(b) => {
                        out.push(b);
                        i += 2;
                    }
                    Err(_) => out.push(b'%'),
                }
            }
            b => out.push(b),
        }
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// dev モード：app/ と public/ を監視し、変更があれば再ビルドして isolate プールを差し替える。
async fn watch(root: PathBuf, workers: usize, shared: Shared) {
    let mut last = latest_mtime(&root);
    loop {
        tokio::time::sleep(Duration::from_millis(300)).await;
        let now = latest_mtime(&root);
        if now <= last {
            continue;
        }
        last = now;
        let r = root.clone();
        let result = tokio::task::spawn_blocking(move || {
            build::build(&r, true)?;
            load_app(&r, workers)
        })
        .await;
        match result {
            Ok(Ok(app)) => {
                *shared.app.write().expect("lock") = Arc::new(app);
                if let Some(reload) = &shared.reload {
                    reload.send_modify(|v| *v += 1);
                }
                println!("moada dev: 再読み込みしました");
            }
            Ok(Err(e)) => eprintln!("moada dev: ビルド失敗: {e:#}"),
            Err(e) => eprintln!("moada dev: {e}"),
        }
    }
}

fn latest_mtime(root: &Path) -> SystemTime {
    fn walk(dir: &Path, max: &mut SystemTime) {
        let Ok(entries) = std::fs::read_dir(dir) else { return };
        for entry in entries.flatten() {
            let path = entry.path();
            if path.is_dir() {
                walk(&path, max);
            } else if let Ok(t) = entry.metadata().and_then(|m| m.modified()) {
                *max = (*max).max(t);
            }
        }
    }
    let mut max = SystemTime::UNIX_EPOCH;
    walk(&root.join("app"), &mut max);
    walk(&root.join("public"), &mut max);
    max
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn decodes_query() {
        assert_eq!(query_param("a=1&path=%2Fusers%2F1%3Fx%3D1", "path").as_deref(), Some("/users/1?x=1"));
        assert_eq!(url_decode("%E3%81%82+b%"), "あ b%");
    }
}
