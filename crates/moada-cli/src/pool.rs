//! V8 isolate プール。CPU コアごとに専用スレッドと isolate を持つ。
//!
//! 1 つの isolate は複数のリクエストを並行に処理する。`fetch` や遅い loader を待つ間も、
//! 同じ isolate で次のリクエストの描画を進められる。
//!
//! Rust → JS：リクエストを受信箱に入れ、`__moada_pump()` を実行する。JS は `op_moada_next` で取り出す。
//! JS → Rust：`op_moada_head` でステータスとヘッダー、`op_moada_chunk*` で本文の断片、
//!            `op_moada_end` で終わりを知らせる。本文は届いた順に HTTP へ流す。

use anyhow::{anyhow, Context as _, Result};
use axum::body::Bytes;
use deno_core::{extension, op2, JsBuffer, JsRuntime, OpState, PollEventLoopOptions, RuntimeOptions, ToJsBuffer};
use deno_error::JsErrorBox;
use serde::{Deserialize, Serialize};
use std::cell::RefCell;
use std::collections::HashMap;
use std::future::{poll_fn, Future};
use deno_core::v8;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, LazyLock, Mutex, Weak};
use std::time::Instant;
use std::task::Poll;
use std::time::Duration;
use tokio::sync::{mpsc, oneshot};

const RUNTIME_JS: &str = include_str!("js/runtime.js");
/// 1 isolate が同時に抱えるリクエストの上限
const MAX_INFLIGHT: usize = 128;

pub type BodyChunk = std::result::Result<Bytes, std::io::Error>;

#[derive(Debug, Deserialize)]
pub struct Head {
    pub status: u16,
    pub headers: Vec<(String, String)>,
}

struct Stream {
    head: Option<oneshot::Sender<Head>>,
    body: mpsc::UnboundedSender<BodyChunk>,
}

#[derive(Default)]
struct Streams(HashMap<u32, Stream>);

/// JS がまだ受け取っていないリクエスト（id, payload）
#[derive(Default)]
struct Inbox(std::collections::VecDeque<(u32, String)>);

/// リクエスト本文。JS が `op_moada_body` で取り出す
#[derive(Default)]
struct Bodies(HashMap<u32, Bytes>);

/// 毎回同じソースを実行するので、V8 のコンパイルキャッシュが効く
const PUMP_JS: &str = "globalThis.__moada_pump()";

// ---------- リクエストの受け渡し ----------

/// 次のリクエストを "id\npayload" で返す。なければ空文字列
#[op2]
#[string]
fn op_moada_next(state: &mut OpState) -> String {
    match state.borrow_mut::<Inbox>().0.pop_front() {
        Some((id, payload)) => format!("{id}\n{payload}"),
        None => String::new(),
    }
}

/// リクエスト本文を取り出す（1 回だけ）。なければ空
#[op2]
#[buffer]
fn op_moada_body(state: &mut OpState, #[smi] id: u32) -> Vec<u8> {
    state.borrow_mut::<Bodies>().0.remove(&id).map(|b| b.to_vec()).unwrap_or_default()
}

// ---------- 応答用の op ----------

#[op2(fast)]
fn op_moada_head(state: &mut OpState, #[smi] id: u32, #[string] head: &str) -> Result<(), JsErrorBox> {
    let head: Head = serde_json::from_str(head).map_err(|e| JsErrorBox::type_error(e.to_string()))?;
    if let Some(tx) = state.borrow_mut::<Streams>().0.get_mut(&id).and_then(|s| s.head.take()) {
        let _ = tx.send(head);
    }
    Ok(())
}

#[op2(fast)]
fn op_moada_chunk(state: &mut OpState, #[smi] id: u32, #[buffer] data: &[u8]) {
    if let Some(s) = state.borrow::<Streams>().0.get(&id) {
        let _ = s.body.send(Ok(Bytes::copy_from_slice(data)));
    }
}

#[op2(fast)]
fn op_moada_chunk_str(state: &mut OpState, #[smi] id: u32, #[string] data: &str) {
    if let Some(s) = state.borrow::<Streams>().0.get(&id) {
        let _ = s.body.send(Ok(Bytes::copy_from_slice(data.as_bytes())));
    }
}

#[op2(fast)]
fn op_moada_end(state: &mut OpState, #[smi] id: u32) {
    // 送信側を落とすと HTTP の本文が終わる
    state.borrow_mut::<Streams>().0.remove(&id);
    state.borrow_mut::<Bodies>().0.remove(&id);
}

// ---------- fetch ----------

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct FetchRequest {
    url: String,
    method: String,
    headers: Vec<(String, String)>,
    body: Option<JsBuffer>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct FetchResponse {
    status: u16,
    status_text: String,
    headers: Vec<(String, String)>,
    url: String,
    redirected: bool,
    body: ToJsBuffer,
}

thread_local! {
    // 接続プールは isolate のスレッド（とその tokio ランタイム）ごとに持つ
    static HTTP: RefCell<Option<reqwest::Client>> = const { RefCell::new(None) };
}

fn http_client() -> Result<reqwest::Client, JsErrorBox> {
    HTTP.with(|c| {
        let mut c = c.borrow_mut();
        if c.is_none() {
            let client = reqwest::Client::builder()
                .user_agent(concat!("MoadaRouter/", env!("CARGO_PKG_VERSION")))
                .timeout(Duration::from_secs(30))
                .build()
                .map_err(|e| JsErrorBox::generic(e.to_string()))?;
            *c = Some(client);
        }
        Ok(c.clone().expect("初期化済み"))
    })
}

#[op2]
#[serde]
async fn op_moada_fetch(#[serde] req: FetchRequest) -> Result<FetchResponse, JsErrorBox> {
    let type_err = |e: &dyn std::fmt::Display| JsErrorBox::type_error(format!("fetch failed: {e}"));
    let method = reqwest::Method::from_bytes(req.method.as_bytes()).map_err(|e| type_err(&e))?;
    let mut builder = http_client()?.request(method, &req.url);
    for (k, v) in &req.headers {
        builder = builder.header(k, v);
    }
    if let Some(body) = req.body {
        builder = builder.body(body.to_vec());
    }
    let res = builder.send().await.map_err(|e| type_err(&e))?;
    let status = res.status();
    let url = res.url().to_string();
    let headers = res
        .headers()
        .iter()
        .filter_map(|(k, v)| Some((k.as_str().to_string(), v.to_str().ok()?.to_string())))
        .collect();
    let body = res.bytes().await.map_err(|e| type_err(&e))?;
    Ok(FetchResponse {
        status: status.as_u16(),
        status_text: status.canonical_reason().unwrap_or("").to_string(),
        headers,
        redirected: url != req.url,
        url,
        body: body.to_vec().into(),
    })
}

extension!(
    moada_ext,
    ops = [op_moada_next, op_moada_body, op_moada_head, op_moada_chunk, op_moada_chunk_str, op_moada_end, op_moada_fetch]
);

// ---------- プール ----------

struct Job {
    payload: String,
    body: Bytes,
    head: oneshot::Sender<Head>,
    stream: mpsc::UnboundedSender<BodyChunk>,
}

/// isolate の設定
pub struct PoolOptions {
    /// `globalThis.process.env` に入れる JSON
    pub env_json: Arc<String>,
    /// 1 回の同期的な JS の実行がこれより長ければ打ち切る
    pub js_timeout: Duration,
    /// V8 ヒープの上限（バイト）
    pub max_heap: usize,
}

impl PoolOptions {
    /// `MOADA_JS_TIMEOUT_MS`（既定 5000）と `MOADA_MAX_HEAP_MB`（既定 512）を読む
    pub fn from_env(env_json: Arc<String>) -> Self {
        let num = |k: &str, d: u64| std::env::var(k).ok().and_then(|v| v.parse::<u64>().ok()).filter(|&v| v > 0).unwrap_or(d);
        Self {
            env_json,
            js_timeout: Duration::from_millis(num("MOADA_JS_TIMEOUT_MS", 5000)),
            max_heap: (num("MOADA_MAX_HEAP_MB", 512) as usize) << 20,
        }
    }
}

static START: LazyLock<Instant> = LazyLock::new(Instant::now);

fn now_ms() -> u64 {
    START.elapsed().as_millis() as u64 + 1
}

/// ワーカーごとの見張り。JS を実行している間だけ `busy_since` に開始時刻が入る
#[derive(Default)]
struct Guard {
    busy_since: AtomicU64,
    /// 時間切れで止めた
    timed_out: AtomicBool,
    /// メモリの上限に近づいたので止めた
    out_of_memory: AtomicBool,
    handle: Mutex<Option<v8::IsolateHandle>>,
}

impl Guard {
    fn enter(&self) {
        self.busy_since.store(now_ms(), Ordering::Release);
    }
    fn leave(&self) {
        self.busy_since.store(0, Ordering::Release);
    }
    /// isolate を止めたなら、その理由
    fn stopped(&self, timeout: Duration) -> Option<String> {
        if self.out_of_memory.swap(false, Ordering::AcqRel) {
            self.timed_out.store(false, Ordering::Release);
            return Some("JS のメモリが上限（MOADA_MAX_HEAP_MB）に達したので打ち切りました".into());
        }
        if self.timed_out.swap(false, Ordering::AcqRel) {
            return Some(format!(
                "JS が {} ms 以上処理を返さなかったので打ち切りました（MOADA_JS_TIMEOUT_MS）",
                timeout.as_millis()
            ));
        }
        None
    }
}

/// 各ワーカーの見張りを定期的に調べ、長く止まらない JS を打ち切る。プールが破棄されると終わる
fn watchdog(guards: Weak<Vec<Arc<Guard>>>, timeout: Duration) {
    let limit = timeout.as_millis() as u64;
    let tick = Duration::from_millis((limit / 4).clamp(10, 50));
    while let Some(guards) = guards.upgrade() {
        let now = now_ms();
        for g in guards.iter() {
            let since = g.busy_since.load(Ordering::Acquire);
            if since != 0 && now.saturating_sub(since) > limit && !g.timed_out.load(Ordering::Acquire) {
                g.timed_out.store(true, Ordering::Release);
                if let Some(h) = g.handle.lock().expect("lock").as_ref() {
                    h.terminate_execution();
                }
            }
        }
        drop(guards);
        std::thread::sleep(tick);
    }
}

pub struct Pool {
    tx: async_channel::Sender<Job>,
    _guards: Arc<Vec<Arc<Guard>>>,
}

impl Pool {
    /// `workers` 個の isolate を起動し、全員がサーバーバンドルを読み込み終えるまで待つ。
    pub fn new(workers: usize, bundle: Arc<String>, opts: PoolOptions) -> Result<Self> {
        let opts = Arc::new(opts);
        let (tx, rx) = async_channel::bounded::<Job>(workers * 256);
        let (ready_tx, ready_rx) = std::sync::mpsc::channel::<Result<()>>();
        let guards: Arc<Vec<Arc<Guard>>> = Arc::new((0..workers).map(|_| Arc::new(Guard::default())).collect());
        for i in 0..workers {
            let rx = rx.clone();
            let bundle = bundle.clone();
            let ready = ready_tx.clone();
            let guard = guards[i].clone();
            let opts = opts.clone();
            std::thread::Builder::new()
                .name(format!("moada-js-{i}"))
                .stack_size(8 * 1024 * 1024)
                .spawn(move || worker(rx, bundle, opts, guard, ready))
                .context("JS ワーカースレッドを起動できません")?;
        }
        drop(ready_tx);
        for _ in 0..workers {
            ready_rx.recv().context("JS ワーカーが起動中に終了しました")??;
        }
        let weak = Arc::downgrade(&guards);
        let timeout = opts.js_timeout;
        std::thread::Builder::new()
            .name("moada-watchdog".into())
            .spawn(move || watchdog(weak, timeout))
            .context("見張りのスレッドを起動できません")?;
        Ok(Self { tx, _guards: guards })
    }

    /// リクエストを渡し、ステータスとヘッダーが決まった時点で返す。本文は受信側から順に届く。
    pub async fn call(&self, payload: String, request_body: Bytes) -> Result<(Head, mpsc::UnboundedReceiver<BodyChunk>)> {
        let (head_tx, head_rx) = oneshot::channel();
        let (body_tx, body_rx) = mpsc::unbounded_channel();
        self.tx
            .send(Job { payload, body: request_body, head: head_tx, stream: body_tx })
            .await
            .map_err(|_| anyhow!("JS ワーカーが停止しています"))?;
        let head = head_rx.await.map_err(|_| anyhow!("JS がレスポンスを返しませんでした"))?;
        Ok((head, body_rx))
    }
}

enum Event {
    Job(Job),
    Closed,
    Idle,
    LoopError(String),
}

enum Exit {
    Closed,
    Restart(String),
}

fn worker(
    rx: async_channel::Receiver<Job>,
    bundle: Arc<String>,
    opts: Arc<PoolOptions>,
    guard: Arc<Guard>,
    ready: std::sync::mpsc::Sender<Result<()>>,
) {
    let rt = match tokio::runtime::Builder::new_current_thread().enable_all().build() {
        Ok(rt) => rt,
        Err(e) => {
            let _ = ready.send(Err(e.into()));
            return;
        }
    };
    rt.block_on(async move {
        let mut ready = Some(ready);
        loop {
            let created = create_runtime(&bundle, &opts, &guard);
            let mut js = match (created, ready.take()) {
                (Ok(js), Some(r)) => {
                    let _ = r.send(Ok(()));
                    js
                }
                (Ok(js), None) => js,
                (Err(e), Some(r)) => {
                    let _ = r.send(Err(e));
                    return;
                }
                (Err(e), None) => {
                    eprintln!("moada: JS ワーカーを作り直せませんでした: {e:#}");
                    return;
                }
            };
            match serve(&mut js, &rx, &opts, &guard).await {
                Exit::Closed => break,
                Exit::Restart(reason) => {
                    eprintln!("moada: {reason}。処理中のリクエストを失敗させ、JS ワーカーを作り直します");
                    fail_all(&mut js, &reason);
                    *guard.handle.lock().expect("lock") = None;
                    guard.leave();
                    drop(js);
                    // 止める指示が古い isolate に届く前に入れ替わった場合に備えて消しておく
                    guard.timed_out.store(false, Ordering::Release);
                    guard.out_of_memory.store(false, Ordering::Release);
                }
            }
        }
    });
}

fn create_runtime(bundle: &str, opts: &PoolOptions, guard: &Arc<Guard>) -> Result<JsRuntime> {
    let mut js = JsRuntime::new(RuntimeOptions {
        extensions: vec![moada_ext::init()],
        create_params: Some(v8::CreateParams::default().heap_limits(0, opts.max_heap)),
        ..Default::default()
    });
    let handle = js.v8_isolate().thread_safe_handle();
    *guard.handle.lock().expect("lock") = Some(handle.clone());
    {
        let guard = guard.clone();
        // 上限に近づいたら実行を止め、止めるまでの間だけ少し余裕を与える（そのままだとプロセスごと落ちる）
        js.add_near_heap_limit_callback(move |current, _initial| {
            guard.out_of_memory.store(true, Ordering::Release);
            handle.terminate_execution();
            current + (64 << 20)
        });
    }
    js.op_state().borrow_mut().put(Streams::default());
    js.op_state().borrow_mut().put(Inbox::default());
    js.op_state().borrow_mut().put(Bodies::default());

    let env = format!("globalThis.process ??= {{}};\nglobalThis.process.env = {};\n", opts.env_json);
    guard.enter();
    let init = js
        .execute_script("moada:runtime.js", RUNTIME_JS)
        .and_then(|_| js.execute_script("moada:env.js", env))
        .and_then(|_| js.execute_script("moada:server.js", bundle.to_owned()))
        .map(|_| ());
    guard.leave();
    if let Some(reason) = guard.stopped(opts.js_timeout) {
        return Err(anyhow!("サーバーバンドルの読み込み中に{reason}"));
    }
    init.map_err(|e| anyhow!("サーバーバンドルの読み込みに失敗しました: {e}"))?;
    Ok(js)
}

async fn serve(js: &mut JsRuntime, rx: &async_channel::Receiver<Job>, opts: &PoolOptions, guard: &Guard) -> Exit {
    let mut next_id: u32 = 0;
    let mut closed = false;
    loop {
        let inflight = js.op_state().borrow().borrow::<Streams>().0.len();
        if closed && inflight == 0 {
            return Exit::Closed;
        }
        let event = {
            let recv = rx.recv();
            tokio::pin!(recv);
            poll_fn(|cx| {
                // 上限に達していなければ新しいリクエストを受け付ける
                if !closed && inflight < MAX_INFLIGHT {
                    if let Poll::Ready(r) = recv.as_mut().poll(cx) {
                        return Poll::Ready(r.map(Event::Job).unwrap_or(Event::Closed));
                    }
                }
                if inflight > 0 {
                    guard.enter();
                    let r = js.poll_event_loop(cx, PollEventLoopOptions::default());
                    guard.leave();
                    // 止めたあとは Pending のまま起こされないことがあるので、ここで抜ける
                    if guard.timed_out.load(Ordering::Acquire) || guard.out_of_memory.load(Ordering::Acquire) {
                        return Poll::Ready(Event::LoopError("execution terminated".into()));
                    }
                    match r {
                        Poll::Ready(Ok(())) => return Poll::Ready(Event::Idle),
                        Poll::Ready(Err(e)) => return Poll::Ready(Event::LoopError(e.to_string())),
                        Poll::Pending => {}
                    }
                }
                Poll::Pending
            })
            .await
        };

        match event {
            Event::Job(job) => {
                // すでに届いているリクエストもまとめて受け取り、1 回のスクリプト実行で処理する
                let mut batch = vec![job];
                while inflight + batch.len() < MAX_INFLIGHT {
                    match rx.try_recv() {
                        Ok(j) => batch.push(j),
                        Err(_) => break,
                    }
                }
                {
                    let state = js.op_state();
                    let mut state = state.borrow_mut();
                    for job in batch {
                        next_id = next_id.wrapping_add(1);
                        state
                            .borrow_mut::<Streams>()
                            .0
                            .insert(next_id, Stream { head: Some(job.head), body: job.stream });
                        if !job.body.is_empty() {
                            state.borrow_mut::<Bodies>().0.insert(next_id, job.body);
                        }
                        state.borrow_mut::<Inbox>().0.push_back((next_id, job.payload));
                    }
                }
                guard.enter();
                let r = js.execute_script("moada:pump", PUMP_JS);
                guard.leave();
                if let Some(reason) = guard.stopped(opts.js_timeout) {
                    return Exit::Restart(reason);
                }
                if let Err(e) = r {
                    eprintln!("moada: リクエストの開始に失敗しました: {e}");
                    let state = js.op_state();
                    let mut state = state.borrow_mut();
                    let ids: Vec<u32> = state.borrow_mut::<Inbox>().0.drain(..).map(|(id, _)| id).collect();
                    for id in ids {
                        state.borrow_mut::<Streams>().0.remove(&id);
                    }
                }
            }
            Event::Closed => closed = true,
            // イベントループが空になったのに終わっていないリクエストは、もう応答できない
            Event::Idle => {
                if let Some(reason) = guard.stopped(opts.js_timeout) {
                    return Exit::Restart(reason);
                }
                fail_all(js, "JS が応答を終えないままイベントループが空になりました")
            }
            Event::LoopError(e) => {
                if let Some(reason) = guard.stopped(opts.js_timeout) {
                    return Exit::Restart(reason);
                }
                eprintln!("moada: JS のエラー: {e}");
                fail_all(js, &e);
            }
        }
        // 止める指示が JS の外で届いた場合も、次の実行で失敗するので先に作り直す
        if let Some(reason) = guard.stopped(opts.js_timeout) {
            return Exit::Restart(reason);
        }
    }
}

fn fail_all(js: &mut JsRuntime, reason: &str) {
    let streams = std::mem::take(&mut js.op_state().borrow_mut().borrow_mut::<Streams>().0);
    for (_, s) in streams {
        if s.head.is_none() {
            // ヘッダーはもう送った：本文をエラーで打ち切る
            let _ = s.body.send(Err(std::io::Error::other(reason.to_string())));
        }
        // head が残っている場合は、送信側を落とすと呼び出し側が 500 を返す
    }
}
