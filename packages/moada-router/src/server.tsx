// moada-router/server：V8 isolate 内で動くリクエストハンドラ。
// Rust がルートマッチを済ませたリクエストを受け取り、action → loader → ストリーミング SSR を行う。
//
// リクエストの種類（Rust が決める）：
//   document  通常のページ。POST は JS なしのフォーム送信として action も実行する
//   data      クライアント遷移の loader。`_routes=a,b` があればそのルートの loader だけを実行する
//   action    クライアントからの送信。action だけを実行する（loader の再実行はブラウザが別に頼む）
// data と action の応答は NDJSON：1 行目が結果、続く行が遅延データ（Promise）の結果
import * as React from "react";
// Node 版は文字列を 4KB のバッファへ直接書き込むので、ブラウザ版より確保が少なく速い。
// Node の組み込みモジュールは build 時に moada-router/shims/* へ差し替える
import { renderToPipeableStream } from "react-dom/server.node";
import {
  DataWithResponseInit,
  IDLE,
  RouterContext,
  RouterView,
  isRouteErrorResponse,
  routeErrorResponse,
  serializeState,
  escapeScript,
  type RouteManifestEntry,
  type RouteMatch,
  type RouteModule,
  type RouterApi,
  type RouterState,
} from "./index";
import { encode } from "./serialize";

declare global {
  // runtime.js が定義する
  function __moada_respond(id: number, res: SimpleResponse): void;
  function __moada_head(id: number, status: number, headers: [string, string][]): void;
  function __moada_write(id: number, chunk: string | Uint8Array): void;
  function __moada_end(id: number): void;
  function __moada_body(id: number): Uint8Array | null;
}

export type Payload = {
  kind: "document" | "data" | "action";
  method: string;
  url: string;
  headers: [string, string][];
  matches: RouteMatch[];
  notFound: boolean;
};

export type SimpleResponse = { status: number; headers: [string, string][]; body: string | Uint8Array | null };
export type StreamResponse = {
  status: number;
  headers: [string, string][];
  pump: (write: (chunk: string | Uint8Array) => void) => Promise<void>;
};
export type HandlerResult = SimpleResponse | StreamResponse;

type Redirect = { redirect: string; status: number; headers: Headers; reload: boolean; replace: boolean };
type Unwrapped = Redirect | { redirect?: undefined; data: unknown; status?: number; headers: Headers };
type Shell = { pipe: (destination: object) => void; abort: (reason?: unknown) => void };

/** 遅延データがこの時間内に決着しなければ reject 扱いにする（React Router の streamTimeout と同じ） */
const STREAM_TIMEOUT = 5000;

const HTML = ["content-type", "text/html; charset=utf-8"] as [string, string];
const JSON_CT = ["content-type", "application/json; charset=utf-8"] as [string, string];
const NDJSON = ["content-type", "application/x-ndjson; charset=utf-8"] as [string, string];
const TEXT = ["content-type", "text/plain; charset=utf-8"] as [string, string];
const BOT = /bot|crawl|spider|slurp|facebookexternalhit|embedly|preview/i;
/** loader / action の Response からページの応答に引き継がないヘッダー */
const HOP = new Set(["content-type", "content-length", "location", "transfer-encoding", "x-moada-reload-document", "x-moada-replace"]);

const NOOP_ROUTER: RouterApi = {
  navigate: async () => {},
  submit: async () => {},
  fetcherLoad: async () => {},
  fetcherSubmit: async () => {},
  fetcherDelete: () => {},
  revalidate: async () => {},
  prefetch: () => {},
  getBlocker: () => {},
  deleteBlocker: () => {},
};

export function createRequestHandler(opts: {
  routes: RouteManifestEntry[];
  modules: Record<string, RouteModule>;
  entry: string;
  css?: string[];
  /** false（本番）なら、loader / action などで起きたエラーの中身をブラウザに送らない */
  dev?: boolean;
}) {
  const { routes, modules, entry } = opts;
  serializeError = opts.dev ? toErrorData : sanitizeError;
  const css = opts.css ?? [];
  const byId = new Map(routes.map((r) => [r.id, r]));

  // Rust のサーバー（moada start）から呼ばれる入口。応答は __moada_* で Rust に渡す
  async function handle(id: number, raw: string) {
    let res: HandlerResult;
    try {
      const p = JSON.parse(raw) as Payload;
      const body = p.method !== "GET" && p.method !== "HEAD" ? __moada_body(id) : null;
      res = await handleRequest(p, body);
    } catch (e: any) {
      console.error(e?.stack ?? String(e));
      res = { status: 500, headers: [TEXT], body: "Internal Server Error" };
    }
    if (!("pump" in res)) {
      __moada_respond(id, res);
      return;
    }
    __moada_head(id, res.status, res.headers);
    try {
      await res.pump((chunk) => __moada_write(id, chunk));
    } catch (e: any) {
      console.error(e?.stack ?? String(e));
    } finally {
      __moada_end(id);
    }
  }

  // Rust 以外の実行環境（Cloudflare Workers など）は、request を直接呼んで応答を組み立てる
  return Object.assign(handle, { request: handleRequest });

  async function handleRequest(p: Payload, body: Uint8Array | null): Promise<HandlerResult> {
    const url = new URL(p.url);
    // ブラウザが「この loader だけ」と指定したもの
    const only = url.searchParams.has("_routes") ? new Set(url.searchParams.get("_routes")!.split(",").filter(Boolean)) : null;
    url.searchParams.delete("_routes");
    const isSubmission = p.method !== "GET" && p.method !== "HEAD";
    const request = new Request(url.href, { method: p.method, headers: p.headers, body: isSubmission ? (body as BodyInit | null) : null });
    const matches = p.matches;

    // リソースルート：default エクスポートのないルートは、loader / action の Response をそのまま返す
    const leaf = matches[matches.length - 1];
    const leafModule = modules[leaf.routeId];
    if (!p.notFound && p.kind === "document" && leafModule && !leafModule.default) {
      return resourceRoute(leafModule, request, leaf, isSubmission);
    }

    const deferred = new DeferredStream();
    const out = new Headers();

    if (p.kind === "action") return clientAction(p, url, request, deferred);

    const errors: Record<string, unknown> = {};
    let status = 200;
    let renderEnd = matches.length;
    let actionData: unknown = null;
    let actionRouteId: string | null = null;
    let actionHeaders: Headers | undefined;
    let errorRouteId: string | undefined;

    const fail = (index: number, error: unknown) => {
      const b = boundaryIndex(matches, index);
      if (!(matches[b].routeId in errors)) errors[matches[b].routeId] = serializeError(error);
      errorRouteId ??= matches[index]?.routeId;
      renderEnd = Math.min(renderEnd, b + 1);
      status = Math.max(status, errorStatus(error));
    };

    if (p.notFound) {
      fail(0, routeErrorResponse(404, "Not Found", `${url.pathname} にマッチするルートがありません`));
    } else if (isSubmission) {
      // JS なしのフォーム送信
      const ti = actionTargetIndex(matches, url);
      const target = matches[ti];
      const action = modules[target.routeId]?.action;
      actionRouteId = target.routeId;
      if (!action) {
        fail(ti, routeErrorResponse(405, "Method Not Allowed", `${target.routeId} に action がありません`));
      } else {
        try {
          const r = await unwrap(await action({ request, params: target.params, context: {} }));
          if (r.redirect !== undefined) return redirectResponse("document", r);
          actionData = r.data;
          actionHeaders = r.headers;
          if (r.status) status = r.status;
        } catch (e) {
          const r = await thrownRedirect(e);
          if (r) return redirectResponse("document", r);
          fail(ti, e);
        }
      }
    }

    // loader はマッチしたルートぶん並列に実行する
    const loaderRequest = isSubmission ? new Request(url.href, { headers: p.headers }) : request;
    const loaderHeaders = new Map<string, Headers>();
    const results = await Promise.all(
      matches.slice(0, renderEnd).map(async (m) => {
        const loader = modules[m.routeId]?.loader;
        if (!loader || (only && !only.has(m.routeId))) return null;
        try {
          return { ok: true as const, value: await unwrap(await loader({ request: loaderRequest, params: m.params, context: {} })) };
        } catch (error) {
          return { ok: false as const, error };
        }
      }),
    );

    const loaderData: Record<string, unknown> = {};
    for (let i = 0; i < results.length; i++) {
      const r = results[i];
      if (!r) continue;
      if (r.ok) {
        if (r.value.redirect !== undefined) return redirectResponse(p.kind, r.value);
        loaderData[matches[i].routeId] = r.value.data;
        loaderHeaders.set(matches[i].routeId, r.value.headers);
      } else {
        const redir = await thrownRedirect(r.error);
        if (redir) return redirectResponse(p.kind, redir);
        fail(i, r.error);
      }
    }
    const rendered = matches.slice(0, renderEnd);
    for (const k of Object.keys(loaderData)) {
      if (!rendered.some((m) => m.routeId === k)) delete loaderData[k];
    }
    mergeHeaders(out, computeHeaders(rendered, loaderHeaders, actionHeaders, actionRouteId, errorRouteId, Object.keys(errors).length > 0));

    // Promise は id に置き換え、結果は後からストリームで送る
    const encodedLoaderData: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(loaderData)) encodedLoaderData[k] = encode(v, deferred.sink);
    const encodedErrors = Object.keys(errors).length ? (encode(errors) as Record<string, unknown>) : null;

    if (p.kind === "data") {
      const first = { status, loaderData: encodedLoaderData, errors: encodedErrors, notFound: p.notFound || undefined };
      return ndjson(first, deferred, out);
    }

    const state: RouterState = {
      location: { pathname: url.pathname, search: url.search, hash: "", state: null, key: "default" },
      matches: rendered,
      loaderData: encodedLoaderData,
      actionData: encode(actionData, deferred.sink),
      actionRouteId: actionData == null ? null : actionRouteId,
      errors: encodedErrors,
      entry,
    };
    // 描画には元の値（本物の Promise や Date）をそのまま使う
    const live = { ...state, loaderData, actionData, errors: Object.keys(errors).length ? errors : null };

    // クローラーには全部そろってから返す
    const waitForAll = BOT.test(request.headers.get("user-agent") ?? "");
    let shell: Shell;
    try {
      shell = await render(state, live, waitForAll);
    } catch (e) {
      // シェルの描画に失敗：最も深いマッチから近い ErrorBoundary で描き直す
      const b = boundaryIndex(rendered, rendered.length - 1);
      const err = serializeError(e);
      const routeId = rendered[b].routeId;
      const fallback = { ...state, matches: rendered.slice(0, b + 1), errors: { ...(state.errors ?? {}), [routeId]: encode(err) } };
      const liveFallback = { ...live, matches: fallback.matches, errors: { ...(live.errors ?? {}), [routeId]: err } };
      status = 500;
      try {
        shell = await render(fallback, liveFallback, waitForAll);
      } catch (e2: any) {
        console.error(e2?.stack ?? String(e2));
        return { status: 500, headers: [TEXT], body: "Internal Server Error" };
      }
    }

    return {
      status,
      headers: [HTML, ...(out as any)],
      pump: (write) =>
        new Promise<void>((resolve, reject) => {
          // React が書いた断片は flush()（1 回分の書き出しの終わり）まで溜め、まとめて 1 回で送る。
          // flush() の時点は必ず HTML の区切りなので、遅延データの <script> もそこで差し込む
          const parts: (string | Uint8Array)[] = [];
          const scripts: string[] = [];
          let reactDone = false;
          let deferredDone = false;
          let inReactWrite = false;
          const timer = setTimeout(() => shell.abort(new Error("ストリーミングがタイムアウトしました")), STREAM_TIMEOUT + 1000);
          const flush = () => {
            inReactWrite = false;
            if (scripts.length) parts.push(scripts.splice(0).join(""));
            if (parts.length) write(concat(parts.splice(0)));
          };
          const finish = () => {
            if (!reactDone || !deferredDone) return;
            flush();
            clearTimeout(timer);
            resolve();
          };
          deferred.start((line) => {
            scripts.push(`<script>${deferScript(line)}</script>`);
            // React の書き出しの途中でなければ、すぐ送ってよい
            if (!inReactWrite) flush();
          });
          deferred.done.then(() => {
            deferredDone = true;
            finish();
          });
          const destination = {
            write(chunk: string | Uint8Array) {
              inReactWrite = true;
              parts.push(chunk);
              return true;
            },
            flush,
            end() {
              reactDone = true;
              finish();
            },
            destroy(error?: unknown) {
              clearTimeout(timer);
              reject(error ?? new Error("描画が中断されました"));
            },
            on: () => destination,
            once: () => destination,
            emit: () => false,
            removeListener: () => destination,
          };
          shell.pipe(destination);
        }),
    };
  }

  /** ブラウザからの送信：action だけを実行して結果を返す */
  async function clientAction(p: Payload, url: URL, request: Request, deferred: DeferredStream): Promise<HandlerResult> {
    const matches = p.matches;
    if (p.notFound) {
      const error = routeErrorResponse(404, "Not Found", `${url.pathname} にマッチするルートがありません`);
      return ndjson({ status: 404, actionRouteId: "root", error: encode(error) }, deferred, new Headers());
    }
    const ti = actionTargetIndex(matches, url);
    const target = matches[ti];
    const action = modules[target.routeId]?.action;
    if (!action) {
      const error = routeErrorResponse(405, "Method Not Allowed", `${target.routeId} に action がありません`);
      return ndjson({ status: 405, actionRouteId: target.routeId, error: encode(error) }, deferred, new Headers());
    }
    try {
      const r = await unwrap(await action({ request, params: target.params, context: {} }));
      if (r.redirect !== undefined) return redirectResponse("action", r);
      const headers = new Headers();
      mergeHeaders(headers, r.headers);
      return ndjson({ status: r.status ?? 200, actionRouteId: target.routeId, actionData: encode(r.data, deferred.sink) }, deferred, headers);
    } catch (e) {
      const r = await thrownRedirect(e);
      if (r) return redirectResponse("action", r);
      const error = serializeError(e);
      return ndjson({ status: errorStatus(e), actionRouteId: target.routeId, error: encode(error) }, deferred, new Headers());
    }
  }

  /** シェル（Suspense の外側）が描けた時点で返す。waitForAll なら全部そろうまで待つ */
  function render(state: RouterState, live: RouterState, waitForAll: boolean): Promise<Shell> {
    const stateScript = serializeState(state);
    // clientLoader をハイドレーション時に実行するルートは、サーバーでは HydrateFallback を描く
    const hydrating = new Set(
      live.matches
        .map((m) => m.routeId)
        .filter((id) => {
          const cl = modules[id]?.clientLoader;
          return cl && (cl.hydrate === true || !modules[id]?.loader);
        }),
    );
    const value = {
      state: live,
      routes,
      css,
      modules,
      navigation: IDLE,
      navigationType: "POP" as const,
      fetchers: new Map(),
      blockers: new Map(),
      revalidation: "idle" as const,
      hydrating: hydrating.size ? hydrating : null,
      router: NOOP_ROUTER,
      stateScript,
    };
    return new Promise((resolve, reject) => {
      let aborted = false;
      const stream = renderToPipeableStream(
        <RouterContext.Provider value={value}>
          <RouterView />
        </RouterContext.Provider>,
        {
          onShellReady() {
            if (!waitForAll) queueMicrotask(() => resolve(shell));
          },
          onAllReady() {
            if (waitForAll) queueMicrotask(() => resolve(shell));
          },
          onShellError: reject,
          onError(error: unknown) {
            // Suspense の中のエラーはブラウザ側で描き直されるので、記録だけする
            if (!aborted) console.error("SSR:", (error as Error)?.message ?? error);
          },
        },
      );
      const shell: Shell = {
        pipe: (d) => stream.pipe(d as any),
        abort: (reason) => {
          aborted = true;
          stream.abort(reason);
        },
      };
    });
  }

  async function resourceRoute(mod: RouteModule, request: Request, match: RouteMatch, isSubmission: boolean): Promise<SimpleResponse> {
    const fn = isSubmission ? mod.action : mod.loader;
    if (!fn) return { status: 405, headers: [TEXT], body: "Method Not Allowed" };
    try {
      return await toRaw(await fn({ request, params: match.params, context: {} }));
    } catch (e: any) {
      if (e instanceof Response) return toRaw(e);
      console.error(e?.stack ?? String(e));
      return { status: 500, headers: [TEXT], body: "Internal Server Error" };
    }
  }

  /** index 以下で最も近い ErrorBoundary を持つマッチ。なければ root（既定の画面を使う） */
  function boundaryIndex(matches: RouteMatch[], index: number) {
    for (let i = Math.min(index, matches.length - 1); i >= 0; i--) {
      if (modules[matches[i].routeId]?.ErrorBoundary) return i;
    }
    return 0;
  }

  /** React Router と同じ：末尾がインデックスルートで ?index がなければ、親ルートの action を呼ぶ */
  function actionTargetIndex(matches: RouteMatch[], url: URL) {
    const last = matches.length - 1;
    if (byId.get(matches[last].routeId)?.index && !url.searchParams.has("index") && last > 0) return last - 1;
    return last;
  }

  /**
   * ページの応答ヘッダー。外側のルートから順に、`headers` エクスポートがあればそれで決め、
   * なければ親のヘッダーに loader / action のヘッダーを重ねる。Set-Cookie はすべて引き継ぐ
   */
  function computeHeaders(
    rendered: RouteMatch[],
    loaderHeaders: Map<string, Headers>,
    actionHeaders: Headers | undefined,
    actionRouteId: string | null,
    errorRouteId: string | undefined,
    hasErrors: boolean,
  ) {
    // headers エクスポートも loader / action のヘッダーもなければ何もしない
    if (
      !rendered.some((m) => modules[m.routeId]?.headers) &&
      ![...loaderHeaders.values(), actionHeaders].some((h) => h && !h.keys().next().done)
    ) {
      return new Headers();
    }
    let parent = new Headers();
    const cookies: string[] = [];
    for (const m of rendered) {
      const lh = loaderHeaders.get(m.routeId) ?? new Headers();
      const ah = m.routeId === actionRouteId && actionHeaders ? actionHeaders : new Headers();
      cookies.push(...getSetCookie(lh), ...getSetCookie(ah));
      const fn = modules[m.routeId]?.headers;
      let h: Headers;
      if (fn) {
        h = new Headers(
          fn({ loaderHeaders: lh, parentHeaders: parent, actionHeaders: ah, errorHeaders: hasErrors && m.routeId === errorRouteId ? lh : undefined }),
        );
      } else {
        h = new Headers(parent);
        for (const src of [lh, ah]) for (const [k, v] of src as any) if (k !== "set-cookie") h.set(k, v);
      }
      parent = h;
    }
    const out = new Headers();
    for (const [k, v] of parent as any) if (k !== "set-cookie") out.set(k, v);
    for (const c of [...new Set([...getSetCookie(parent), ...cookies])]) out.append("set-cookie", c);
    return out;
  }
}

function getSetCookie(h: Headers): string[] {
  return typeof (h as any).getSetCookie === "function" ? (h as any).getSetCookie() : h.get("set-cookie") ? [h.get("set-cookie")!] : [];
}

function mergeHeaders(target: Headers, src: Headers) {
  for (const [k, v] of src as any) if (!HOP.has(k)) target.append(k, v);
}

/** NDJSON の応答：1 行目に結果、続く行に遅延データ */
function ndjson(first: unknown, deferred: DeferredStream, headers: Headers): StreamResponse {
  return {
    status: 200,
    headers: [NDJSON, ...(headers as any)],
    pump: async (write) => {
      write(JSON.stringify(first) + "\n");
      deferred.start((line) => write(line + "\n"));
      await deferred.done;
    },
  };
}

/**
 * 応答に含まれる Promise を追跡し、決着するたびに `[id, ok, 値]` の JSON を 1 行ずつ出す。
 * 決着した値の中の Promise も同じ id 空間で続けて送る
 */
class DeferredStream {
  private n = 0;
  private pending = new Set<string>();
  private lines: string[] = [];
  private emit: ((line: string) => void) | null = null;
  private closed = false;
  private finish!: () => void;
  private timer: ReturnType<typeof setTimeout> | undefined;
  readonly done = new Promise<void>((r) => (this.finish = r));

  sink = (p: PromiseLike<unknown>): string => {
    const id = String(this.n++);
    this.pending.add(id);
    Promise.resolve(p).then(
      (v) => this.send(id, true, v),
      (e) => this.send(id, false, serializeError(e)),
    );
    return id;
  };

  /** 書き出し先を決める。それまでに決着したものはここで出す */
  start(emit: (line: string) => void) {
    this.emit = emit;
    for (const l of this.lines.splice(0)) emit(l);
    if (this.pending.size === 0) return this.close();
    this.timer = setTimeout(() => {
      for (const id of [...this.pending]) this.send(id, false, new Error("遅延データがタイムアウトしました"));
    }, STREAM_TIMEOUT);
  }

  private send(id: string, ok: boolean, value: unknown) {
    if (this.closed || !this.pending.has(id)) return;
    let encoded: unknown;
    try {
      encoded = encode(value, this.sink);
    } catch (e) {
      ok = false;
      encoded = encode(serializeError(e));
    }
    this.pending.delete(id);
    const line = JSON.stringify([id, ok, encoded]);
    if (this.emit) this.emit(line);
    else this.lines.push(line);
    if (this.emit && this.pending.size === 0) this.close();
  }

  private close() {
    this.closed = true;
    clearTimeout(this.timer);
    this.finish();
  }
}

/** 文字列と Uint8Array の断片を 1 つの Uint8Array にまとめる */
function concat(parts: (string | Uint8Array)[]): Uint8Array | string {
  if (parts.length === 1) return parts[0];
  const encoder = new TextEncoder();
  const bytes = parts.map((p) => (typeof p === "string" ? encoder.encode(p) : p));
  let total = 0;
  for (const b of bytes) total += b.byteLength;
  const out = new Uint8Array(total);
  let pos = 0;
  for (const b of bytes) {
    out.set(b, pos);
    pos += b.byteLength;
  }
  return out;
}

/** ブラウザで実行する、遅延データを受け渡すスクリプト */
function deferScript(line: string) {
  return `(self.__moadaQ=self.__moadaQ||[]).push(${escapeScript(line)});self.__moadaF&&self.__moadaF()`;
}

async function unwrap(value: unknown): Promise<Unwrapped> {
  if (value instanceof Response) {
    const location = value.headers.get("location");
    if (value.status >= 300 && value.status < 400 && location) {
      return {
        redirect: location,
        status: value.status,
        headers: value.headers,
        reload: value.headers.has("x-moada-reload-document"),
        replace: value.headers.has("x-moada-replace"),
      };
    }
    const text = await value.text();
    const ct = value.headers.get("content-type") ?? "";
    return { data: ct.includes("json") && text ? JSON.parse(text) : text, status: value.status, headers: value.headers };
  }
  if (value instanceof DataWithResponseInit) {
    return { data: value.data, status: value.init?.status, headers: new Headers(value.init?.headers) };
  }
  return { data: value === undefined ? null : value, headers: new Headers() };
}

async function toRaw(value: unknown): Promise<SimpleResponse> {
  if (value instanceof Response) {
    // moada start の Response は本文を _body に持つ。標準の Response（Cloudflare Workers など）は読み出す
    const body = "_body" in value ? ((value as any)._body ?? null) : value.body ? new Uint8Array(await value.arrayBuffer()) : null;
    return { status: value.status, headers: [...(value.headers as any)] as [string, string][], body };
  }
  if (value instanceof DataWithResponseInit) {
    const headers = new Headers(value.init?.headers);
    if (!headers.has("content-type")) headers.set("content-type", JSON_CT[1]);
    return { status: value.init?.status ?? 200, headers: [...(headers as any)] as [string, string][], body: JSON.stringify(value.data) };
  }
  return { status: 200, headers: [JSON_CT], body: JSON.stringify(value ?? null) };
}

async function thrownRedirect(e: unknown) {
  if (e instanceof Response) {
    const r = await unwrap(e);
    if (r.redirect !== undefined) return r;
  }
  return null;
}

function redirectResponse(kind: Payload["kind"], r: Redirect): SimpleResponse {
  const headers: [string, string][] = [];
  for (const [k, v] of r.headers as any) if (!HOP.has(k)) headers.push([k, v]);
  if (kind === "document") return { status: r.status, headers: [...headers, ["location", r.redirect]], body: null };
  const line = { redirect: r.redirect, status: r.status, reload: r.reload || undefined, replace: r.replace || undefined };
  return { status: 200, headers: [NDJSON, ...headers], body: JSON.stringify(line) + "\n" };
}

/** ErrorBoundary やブラウザに渡すエラー。本番では sanitizeError に差し替える */
let serializeError: (e: unknown) => unknown = toErrorData;

/** 本番では、想定外のエラーを中身のないものに置き換える（React Router v7 と同じ） */
function sanitizeError(e: unknown): unknown {
  const data = toErrorData(e);
  if (data instanceof Error) {
    console.error(data.stack ?? String(data));
    const safe = new Error("Unexpected Server Error");
    safe.stack = undefined;
    return safe;
  }
  return data;
}

function toErrorData(e: unknown): unknown {
  if (e instanceof Response) {
    // thrown Response は ErrorResponse に変換する（本文はテキストとして扱う）
    const body = (e as any)._body;
    let data: unknown = body == null ? null : typeof body === "string" ? body : new TextDecoder().decode(body);
    if (typeof data === "string" && (e.headers.get("content-type") ?? "").includes("json")) {
      try {
        data = JSON.parse(data);
      } catch {
        // そのまま
      }
    }
    return routeErrorResponse(e.status, e.statusText || statusText(e.status), data);
  }
  if (e instanceof DataWithResponseInit) {
    const status = e.init?.status ?? 500;
    return routeErrorResponse(status, e.init?.statusText || statusText(status), e.data);
  }
  return e;
}

function errorStatus(e: unknown) {
  if (e instanceof Response) return e.status;
  if (e instanceof DataWithResponseInit) return e.init?.status ?? 500;
  if (isRouteErrorResponse(e)) return e.status;
  return 500;
}

function statusText(status: number) {
  return (
    ({ 400: "Bad Request", 401: "Unauthorized", 403: "Forbidden", 404: "Not Found", 405: "Method Not Allowed", 409: "Conflict", 422: "Unprocessable Entity", 500: "Internal Server Error" } as Record<number, string>)[status] ?? ""
  );
}
