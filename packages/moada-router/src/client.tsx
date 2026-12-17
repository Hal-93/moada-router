// moada-router/client：ブラウザでのハイドレーションとクライアント側の遷移
import * as React from "react";
import { hydrateRoot } from "react-dom/client";
import {
  DeferredRegistry,
  IDLE,
  IDLE_FETCHER,
  RouterContext,
  RouterView,
  randomKey,
  routeErrorResponse,
  type Blocker,
  type BlockerFunction,
  type Fetcher,
  type Location,
  type Navigation,
  type NavigationType,
  type NavigateOptions,
  type RouteManifestEntry,
  type RouteMatch,
  type RouteModule,
  type RouterApi,
  type RouterContextValue,
  type RouterState,
  type Submission,
  type SubmitOptions,
  type SubmitTarget,
} from "./index";
import { RouteTree } from "./matcher";
import { decode } from "./serialize";

type DeferredLine = [id: string, ok: boolean, value: unknown];
type RedirectLine = { redirect: string; status: number; reload?: boolean; replace?: boolean };
type DataLine = { status: number; loaderData: Record<string, unknown>; errors: Record<string, unknown> | null; notFound?: boolean };
type ActionLine = { status: number; actionRouteId: string; actionData?: unknown; error?: unknown };

declare global {
  interface Window {
    __moadaQ?: DeferredLine[];
    __moadaF?: () => void;
  }
}

type HydrateOptions = { routes: RouteManifestEntry[]; modules: Record<string, RouteModule>; dev?: boolean; css?: string[] };

/** 初期状態（__moada_state）を読む。まだ最後まで届いていなければ null */
function readState(): { init: RouterState; raw: string } | null {
  const el = document.getElementById("__moada_state");
  if (!el) return null;
  const raw = el.textContent ?? "";
  try {
    return { init: JSON.parse(raw) as RouterState, raw };
  } catch {
    return null;
  }
}

export function hydrate(opts: HydrateOptions) {
  const state = readState();
  if (state) return start(state, opts);
  if (document.readyState !== "loading") throw new Error("MoadaRouter: __moada_state が見つかりません");

  // バンドル（async）が HTML より先に届いた。初期状態はページの枠と一緒に届くので、それを待って始める。
  // DOMContentLoaded は遅延データを流し終えるまで来ないので、それは待たない
  let started = false;
  const tryStart = () => {
    const state = started ? null : readState();
    if (!state) return;
    started = true;
    observer.disconnect();
    start(state, opts);
  };
  const observer = new MutationObserver(tryStart);
  observer.observe(document, { childList: true, subtree: true, characterData: true });
  document.addEventListener(
    "DOMContentLoaded",
    () => {
      tryStart();
      if (!started) {
        observer.disconnect();
        throw new Error("MoadaRouter: __moada_state が見つかりません");
      }
    },
    { once: true },
  );
}

function start({ init, raw }: { init: RouterState; raw: string }, { routes, modules, dev, css = [] }: HydrateOptions) {

  // HTML の中に流れてくる遅延データの結果を受け取る（バンドルより先に届いたぶんはキューにある）
  const registry = new DeferredRegistry();
  window.__moadaF = () => {
    for (const [id, ok, value] of (window.__moadaQ ?? []).splice(0)) registry.settle(id, ok, value);
  };
  // 新しく開いたページには一意なキーを振る（スクロール位置を他のページと取り違えないため）。再読み込みでは元のキーが残る
  let hs = window.history.state as HistoryState | null;
  if (!hs?.key || hs.key === "default") {
    hs = { key: randomKey(), usr: null, idx: 0 };
    window.history.replaceState(hs, "");
  }
  const initial: RouterState = {
    ...init,
    location: { ...init.location, hash: window.location.hash, state: hs.usr ?? null, key: hs.key },
    loaderData: decodeRecord(init.loaderData, registry.get),
    actionData: decode(init.actionData, registry.get),
    errors: init.errors ? (decode(init.errors) as Record<string, unknown>) : null,
  };
  window.__moadaF();
  if (dev) connectDevReload();

  React.startTransition(() => {
    hydrateRoot(document, <ClientRouter initial={initial} raw={raw} routes={routes} css={css} modules={modules} />);
  });
}

type HistoryState = { key: string; usr: unknown; idx: number };

function decodeRecord(rec: Record<string, unknown>, get: (id: string) => Promise<unknown>) {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(rec)) out[k] = decode(v, get);
  return out;
}

/** dev モード：サーバーが再ビルドしたらページを読み込み直す */
function connectDevReload() {
  let broken = false;
  const es = new EventSource("/__moada/events");
  es.onmessage = (e) => {
    if (e.data === "reload") window.location.reload();
  };
  es.onerror = () => {
    broken = true;
  };
  es.onopen = () => {
    // サーバーが再起動した
    if (broken) window.location.reload();
  };
}

// ---------- 通信 ----------

/**
 * NDJSON の応答を読む。1 行目が届いたら返し、
 * 残りの行（遅延データの結果）は読み続けて registry に渡す。
 */
async function readPayload<T>(res: Response, registry: DeferredRegistry): Promise<T> {
  if (!res.ok || !(res.headers.get("content-type") ?? "").includes("ndjson") || !res.body) {
    throw new Error(`MoadaRouter: 想定外の応答（${res.status}）`);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let first: T | null = null;

  const takeLines = () => {
    let i: number;
    while ((i = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, i).trim();
      buffer = buffer.slice(i + 1);
      if (!line) continue;
      const value = JSON.parse(line);
      if (first === null) first = value;
      else {
        const [id, ok, v] = value as DeferredLine;
        registry.settle(id, ok, v);
      }
    }
  };

  while (first === null) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    takeLines();
  }
  if (first === null) throw new Error("応答が空です");

  // 残りはバックグラウンドで読む
  (async () => {
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        takeLines();
      }
    } catch {
      // 通信が切れた
    } finally {
      registry.rejectPending("遅延データを受け取る前に通信が終わりました");
    }
  })();
  return first;
}

type DataResult = { redirect: RedirectLine } | { data: DataLine; registry: DeferredRegistry };

function dataPath(url: URL, routeIds: string[] | null) {
  const u = new URL(url.href);
  u.hash = "";
  if (routeIds) u.searchParams.set("_routes", routeIds.join(","));
  return u.pathname + u.search;
}

async function requestData(url: URL, routeIds: string[] | null, signal?: AbortSignal): Promise<DataResult> {
  const res = await fetch(`/__moada/data?path=${encodeURIComponent(dataPath(url, routeIds))}`, {
    headers: { accept: "application/x-ndjson" },
    signal,
  });
  const registry = new DeferredRegistry();
  const line = await readPayload<DataLine | RedirectLine>(res, registry);
  return "redirect" in line ? { redirect: line } : { data: line, registry };
}

type ActionResult =
  | { type: "redirect"; redirect: RedirectLine }
  | { type: "data"; status: number; data: unknown }
  | { type: "error"; status: number; error: unknown };

async function requestAction(url: URL, sub: BuiltSubmission, signal?: AbortSignal): Promise<ActionResult> {
  const res = await fetch(`/__moada/action?path=${encodeURIComponent(url.pathname + url.search)}`, {
    method: sub.formMethod,
    headers: sub.contentType ? { "content-type": sub.contentType, accept: "application/x-ndjson" } : { accept: "application/x-ndjson" },
    body: sub.body,
    signal,
  });
  const registry = new DeferredRegistry();
  const line = await readPayload<ActionLine | RedirectLine>(res, registry);
  if ("redirect" in line) return { type: "redirect", redirect: line };
  if (line.error !== undefined) return { type: "error", status: line.status, error: decode(line.error) };
  return { type: "data", status: line.status, data: decode(line.actionData, registry.get) };
}

// ---------- 送信内容 ----------

type BuiltSubmission = Submission & { body?: BodyInit; contentType?: string; url: URL };

function buildSubmission(target: SubmitTarget, opts: SubmitOptions & { action: string }): BuiltSubmission {
  let formData: FormData | undefined;
  let json: unknown;
  let text: string | undefined;
  let encType = opts.encType;
  let method = opts.method;

  if (typeof HTMLElement !== "undefined" && target instanceof HTMLElement) {
    const isForm = target instanceof HTMLFormElement;
    const form = isForm ? target : (target as HTMLButtonElement).form;
    if (!form) throw new Error("送信ボタンが form の中にありません");
    method ??= ((target.getAttribute("formmethod") ?? form.getAttribute("method") ?? "get") as SubmitOptions["method"]);
    encType ??= ((isForm ? null : target.getAttribute("formenctype")) ?? form.getAttribute("enctype") ?? undefined) as SubmitOptions["encType"];
    formData = isForm ? new FormData(form) : new FormData(form, target as HTMLButtonElement);
  } else if (target instanceof FormData) {
    formData = target;
  } else if (target instanceof URLSearchParams) {
    formData = new FormData();
    for (const [k, v] of target) formData.append(k, v);
  } else if (encType === "application/json") {
    json = target;
  } else if (encType === "text/plain") {
    text = String(target ?? "");
  } else if (target && typeof target === "object") {
    formData = new FormData();
    for (const [k, v] of Object.entries(target)) {
      if (v instanceof Blob) formData.append(k, v);
      else if (v != null) formData.append(k, typeof v === "object" ? JSON.stringify(v) : String(v));
    }
  } else formData = new FormData();

  const formMethod = (method ?? "get").toUpperCase();
  encType ??= "application/x-www-form-urlencoded";
  const url = new URL(opts.action, window.location.href);
  const sub: BuiltSubmission = { formMethod, formAction: url.pathname + url.search, formEncType: encType, formData, json, text, url };

  if (formMethod === "GET") {
    // GET は送信内容を検索パラメータにする（?index は残す）
    const sp = new URLSearchParams();
    if (url.searchParams.has("index")) sp.append("index", "");
    for (const [k, v] of formData ?? []) sp.append(k, typeof v === "string" ? v : v.name);
    url.search = sp.toString();
    sub.formAction = url.pathname + url.search;
    return sub;
  }
  if (json !== undefined) {
    sub.body = JSON.stringify(json);
    sub.contentType = "application/json";
  } else if (text !== undefined) {
    sub.body = text;
    sub.contentType = "text/plain;charset=UTF-8";
  } else if (encType === "multipart/form-data") {
    sub.body = formData; // 境界文字列はブラウザが付ける
  } else {
    const sp = new URLSearchParams();
    for (const [k, v] of formData ?? []) sp.append(k, typeof v === "string" ? v : v.name);
    sub.body = sp;
    sub.contentType = "application/x-www-form-urlencoded;charset=UTF-8";
  }
  return sub;
}

// ---------- ルーター ----------

const toLocation = (url: URL, state: unknown = null, key = randomKey()): Location => ({
  pathname: url.pathname,
  search: url.search,
  hash: url.hash,
  state,
  key,
});

const urlOf = (l: { pathname: string; search: string; hash: string }) => new URL(l.pathname + l.search + l.hash, window.location.origin);

type LoadResult =
  | { redirect: RedirectLine }
  | { matches: RouteMatch[]; loaderData: Record<string, unknown>; errors: Record<string, unknown> | null; status: number };

type LoadInput = {
  url: URL;
  current: RouterState;
  /** アクションのエラーなどで、ここより深いルートは描かない */
  initialErrors?: Record<string, unknown>;
  submission?: Submission;
  actionStatus?: number;
  actionResult?: unknown;
  /** すべての loader を呼び直す（revalidate() や同じ URL への遷移） */
  force?: boolean;
  signal?: AbortSignal;
};

type PrefetchEntry = { promise: Promise<DataResult>; at: number };
const PREFETCH_TTL = 10_000;

function ClientRouter({
  initial,
  raw,
  routes,
  css,
  modules,
}: {
  initial: RouterState;
  raw: string;
  routes: RouteManifestEntry[];
  css: string[];
  modules: Record<string, RouteModule>;
}) {
  const tree = React.useMemo(() => new RouteTree(routes), [routes]);
  const byId = React.useMemo(() => new Map(routes.map((r) => [r.id, r])), [routes]);

  // ハイドレーション時に clientLoader を実行するルート（サーバーは HydrateFallback を描いている）
  const initialHydrating = React.useMemo(() => {
    const ids = initial.matches
      .map((m) => m.routeId)
      .filter((id) => {
        const cl = modules[id]?.clientLoader;
        return cl && (cl.hydrate === true || !byId.get(id)?.hasLoader) && !initial.errors?.[id];
      });
    return ids.length ? new Set(ids) : null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [state, setState] = React.useState(initial);
  const [navigation, setNavigation] = React.useState<Navigation>(IDLE);
  const [navigationType, setNavigationType] = React.useState<NavigationType>("POP");
  const [fetchers, setFetchers] = React.useState<Map<string, Fetcher>>(() => new Map());
  const [blockers, setBlockers] = React.useState<Map<string, Blocker>>(() => new Map());
  const [revalidation, setRevalidation] = React.useState<"idle" | "loading">("idle");
  const [hydrating, setHydrating] = React.useState(initialHydrating);

  const stateRef = React.useRef(state);
  stateRef.current = state;
  const fetchersRef = React.useRef(fetchers);
  fetchersRef.current = fetchers;

  const r = React.useRef<{
    navId: number;
    navController: AbortController | null;
    fetcherControllers: Map<string, AbortController>;
    prefetch: Map<string, PrefetchEntry>;
    blockerFns: Map<string, BlockerFunction | boolean>;
    idx: number;
    ignorePop: boolean;
    skipBlockers: boolean;
    pendingScroll: { reset: boolean; hash: string } | null;
  }>(null as any);
  if (!r.current) {
    r.current = {
      navId: 0,
      navController: null,
      fetcherControllers: new Map(),
      prefetch: new Map(),
      blockerFns: new Map(),
      idx: (window.history.state as HistoryState | null)?.idx ?? 0,
      ignorePop: false,
      skipBlockers: false,
      pendingScroll: null,
    };
  }
  const R = r.current;

  const router = React.useMemo<RouterApi>(() => {
    // ---- ヘルパー ----
    const setFetcher = (key: string, f: Fetcher) => setFetchers((prev) => new Map(prev).set(key, f));

    /** index 以下で最も近い ErrorBoundary を持つマッチ */
    const boundaryIndex = (matches: RouteMatch[], index: number) => {
      for (let i = Math.min(index, matches.length - 1); i >= 0; i--) if (modules[matches[i].routeId]?.ErrorBoundary) return i;
      return 0;
    };

    /** 末尾がインデックスルートで ?index がなければ親ルート（React Router と同じ） */
    const targetIndex = (matches: RouteMatch[], url: URL) => {
      const last = matches.length - 1;
      if (byId.get(matches[last].routeId)?.index && !url.searchParams.has("index") && last > 0) return last - 1;
      return last;
    };

    const notFoundMatches = (): RouteMatch[] => [{ routeId: "root", params: {}, pathname: "/" }];

    const cachedData = (url: URL, ids: string[] | null, signal?: AbortSignal) => {
      const key = dataPath(url, ids);
      const hit = R.prefetch.get(key);
      R.prefetch.delete(key);
      if (hit && Date.now() - hit.at < PREFETCH_TTL) return hit.promise;
      return requestData(url, ids, signal);
    };

    /** 1 つのルートのサーバー loader を呼ぶ（clientLoader の serverLoader） */
    const serverLoaderFor = (url: URL, routeId: string, signal?: AbortSignal) => async () => {
      const res = await requestData(url, [routeId], signal);
      if ("redirect" in res) throw redirectError(res.redirect);
      const err = res.data.errors && Object.values(res.data.errors)[0];
      if (err !== undefined && err !== null) throw decode(err);
      return decode(res.data.loaderData[routeId], res.registry.get);
    };

    /** どのルートの loader を呼ぶか決め、サーバーと clientLoader から集める */
    const loadRoutes = async (input: LoadInput): Promise<LoadResult> => {
      const { url, current, submission, signal } = input;
      let matches = tree.match(url.pathname);
      if (!matches) {
        // 404：サーバーに root の loader と 404 のエラーを任せる
        const res = await requestData(url, null, signal);
        if ("redirect" in res) return res;
        return {
          matches: notFoundMatches(),
          loaderData: decodeRecord(res.data.loaderData, res.registry.get),
          errors: res.data.errors ? (decode(res.data.errors) as Record<string, unknown>) : null,
          status: res.data.status,
        };
      }
      const errors: Record<string, unknown> = { ...(input.initialErrors ?? {}) };
      let renderEnd = matches.length;
      for (const id of Object.keys(errors)) {
        const i = matches.findIndex((m) => m.routeId === id);
        if (i >= 0) renderEnd = Math.min(renderEnd, i + 1);
      }

      const currentUrl = urlOf(current.location);
      const serverIds: string[] = [];
      const clientIdx: number[] = [];
      for (let i = 0; i < renderEnd; i++) {
        const m = matches[i];
        const mod = modules[m.routeId] ?? {};
        const route = byId.get(m.routeId);
        if (!mod.clientLoader && !route?.hasLoader) continue;
        const prev = current.matches.find((x) => x.routeId === m.routeId);
        const known = prev && (m.routeId in current.loaderData || !route?.hasLoader);
        let should: boolean;
        if (!prev || !known) should = true;
        else {
          const paramsChanged = prev.pathname !== m.pathname || prev.params["*"] !== m.params["*"];
          const hadError = !!current.errors && m.routeId in current.errors;
          const afterAction = !!submission && submission.formMethod !== "GET" && !(input.actionStatus && input.actionStatus >= 400);
          const defaultShouldRevalidate = !!input.force || paramsChanged || currentUrl.search !== url.search || afterAction || hadError;
          should = mod.shouldRevalidate
            ? mod.shouldRevalidate({
                currentUrl,
                currentParams: prev.params,
                nextUrl: url,
                nextParams: m.params,
                formMethod: submission?.formMethod,
                formAction: submission?.formAction,
                formEncType: submission?.formEncType,
                formData: submission?.formData,
                json: submission?.json,
                text: submission?.text,
                actionStatus: input.actionStatus,
                actionResult: input.actionResult,
                defaultShouldRevalidate,
              })
            : defaultShouldRevalidate;
        }
        if (!should) continue;
        if (mod.clientLoader) clientIdx.push(i);
        else serverIds.push(m.routeId);
      }

      const loaderData: Record<string, unknown> = {};
      let status = input.actionStatus && input.actionStatus >= 400 ? input.actionStatus : 200;
      const fail = (i: number, error: unknown) => {
        const b = boundaryIndex(matches!, i);
        if (!(matches![b].routeId in errors)) errors[matches![b].routeId] = error;
      };

      const [serverRes, clientRes] = await Promise.all([
        serverIds.length ? cachedData(url, serverIds, signal) : null,
        Promise.all(
          clientIdx.map(async (i) => {
            const m = matches![i];
            try {
              const value = await modules[m.routeId].clientLoader!({
                request: new Request(url.href, { signal }),
                params: m.params,
                serverLoader: serverLoaderFor(url, m.routeId, signal),
              });
              return { i, ok: true as const, value };
            } catch (error) {
              return { i, ok: false as const, error };
            }
          }),
        ),
      ]);

      if (serverRes) {
        if ("redirect" in serverRes) return serverRes;
        Object.assign(loaderData, decodeRecord(serverRes.data.loaderData, serverRes.registry.get));
        if (serverRes.data.errors) Object.assign(errors, decode(serverRes.data.errors));
        status = Math.max(status, serverRes.data.status);
      }
      for (const c of clientRes) {
        const id = matches[c.i].routeId;
        if (c.ok) {
          const v = c.value;
          if (v instanceof Response && v.status >= 300 && v.status < 400 && v.headers.get("location")) {
            return { redirect: { redirect: v.headers.get("location")!, status: v.status } };
          }
          loaderData[id] = v;
        } else {
          const redir = asRedirect(c.error);
          if (redir) return { redirect: redir };
          fail(c.i, c.error);
          status = Math.max(status, 500);
        }
      }

      // 呼ばなかったルートは今のデータを使い続ける
      for (let i = 0; i < renderEnd; i++) {
        const id = matches[i].routeId;
        if (!(id in loaderData) && id in current.loaderData && !(id in errors)) loaderData[id] = current.loaderData[id];
      }
      for (const id of Object.keys(errors)) {
        const i = matches.findIndex((m) => m.routeId === id);
        if (i >= 0) renderEnd = Math.min(renderEnd, i + 1);
      }
      matches = matches.slice(0, renderEnd);
      return { matches, loaderData, errors: Object.keys(errors).length ? errors : null, status };
    };

    /** アクションを呼ぶ。clientAction があればそちらを使う */
    const callAction = async (matches: RouteMatch[] | null, sub: BuiltSubmission, signal?: AbortSignal): Promise<ActionResult & { routeId: string }> => {
      if (!matches) {
        const error = routeErrorResponse(404, "Not Found", `${sub.url.pathname} にマッチするルートがありません`);
        return { type: "error", status: 404, error, routeId: "root" };
      }
      const ti = targetIndex(matches, sub.url);
      const m = matches[ti];
      const clientAction = modules[m.routeId]?.clientAction;
      if (!clientAction) {
        if (!byId.get(m.routeId)?.hasAction) {
          return { type: "error", status: 405, error: routeErrorResponse(405, "Method Not Allowed", `${m.routeId} に action がありません`), routeId: m.routeId };
        }
        return { ...(await requestAction(sub.url, sub, signal)), routeId: m.routeId };
      }
      try {
        const value = await clientAction({
          request: new Request(sub.url.href, { method: sub.formMethod, body: sub.body, headers: sub.contentType ? { "content-type": sub.contentType } : undefined, signal }),
          params: m.params,
          serverAction: async () => {
            const res = await requestAction(sub.url, sub, signal);
            if (res.type === "redirect") throw redirectError(res.redirect);
            if (res.type === "error") throw res.error;
            return res.data;
          },
        });
        if (value instanceof Response && value.status >= 300 && value.status < 400 && value.headers.get("location")) {
          return { type: "redirect", redirect: { redirect: value.headers.get("location")!, status: value.status }, routeId: m.routeId };
        }
        return { type: "data", status: 200, data: value, routeId: m.routeId };
      } catch (error) {
        const redir = asRedirect(error);
        if (redir) return { type: "redirect", redirect: redir, routeId: m.routeId };
        return { type: "error", status: 500, error, routeId: m.routeId };
      }
    };

    /** 遷移を確定する：履歴を更新し、状態を差し替える */
    const commit = (
      next: Omit<RouterState, "location" | "entry" | "actionData" | "actionRouteId"> & { actionData?: unknown; actionRouteId?: string | null },
      location: Location,
      historyAction: NavigationType | null,
      preventScrollReset?: boolean,
    ) => {
      const href = location.pathname + location.search + location.hash;
      if (historyAction === "PUSH" || historyAction === "REPLACE") {
        (window as any).__moadaSaveScroll?.();
        if (historyAction === "PUSH") R.idx += 1;
        const hs: HistoryState = { key: location.key, usr: location.state, idx: R.idx };
        if (historyAction === "PUSH") window.history.pushState(hs, "", href);
        else window.history.replaceState(hs, "", href);
      }
      if (historyAction && historyAction !== "POP") R.pendingScroll = { reset: !preventScrollReset, hash: location.hash };
      const full: RouterState = {
        ...stateRef.current,
        ...next,
        location,
        actionData: next.actionData ?? null,
        actionRouteId: next.actionRouteId ?? null,
      };
      stateRef.current = full;
      React.startTransition(() => {
        setState(full);
        setNavigation(IDLE);
        if (historyAction) setNavigationType(historyAction);
      });
    };

    const followRedirect = (redir: RedirectLine, push: boolean, redirects: number) => {
      const next = new URL(redir.redirect, window.location.href);
      if (redir.reload || next.origin !== window.location.origin || redirects > 10) {
        if (redir.replace) window.location.replace(next.href);
        else window.location.assign(next.href);
        return;
      }
      return startNavigation({
        url: next,
        historyAction: redir.replace || !push ? "REPLACE" : "PUSH",
        redirects: redirects + 1,
      });
    };

    type NavInput = {
      url: URL;
      historyAction: NavigationType;
      state?: unknown;
      key?: string;
      preventScrollReset?: boolean;
      submission?: BuiltSubmission;
      redirects?: number;
    };

    const checkBlockers = (nextLocation: Location, historyAction: NavigationType, proceed: () => void) => {
      if (R.skipBlockers) {
        R.skipBlockers = false;
        return false;
      }
      for (const [key, fn] of R.blockerFns) {
        const blocked = typeof fn === "function" ? fn({ currentLocation: stateRef.current.location, nextLocation, historyAction }) : fn;
        if (!blocked) continue;
        setBlockers((prev) =>
          new Map(prev).set(key, {
            state: "blocked",
            location: nextLocation,
            reset: () => setBlockers((p) => new Map(p).set(key, UNBLOCKED)),
            proceed: () => {
              setBlockers((p) => new Map(p).set(key, { state: "proceeding", location: nextLocation, reset: undefined, proceed: undefined }));
              R.skipBlockers = true;
              proceed();
              setBlockers((p) => new Map(p).set(key, UNBLOCKED));
            },
          }),
        );
        return true;
      }
      return false;
    };

    const startNavigation = async (input: NavInput): Promise<void> => {
      const { url, submission } = input;
      const location = toLocation(url, input.state ?? null, input.key);
      if (input.historyAction !== "POP" && !input.redirects && checkBlockers(location, input.historyAction, () => void startNavigation(input))) return;

      const id = ++R.navId;
      R.navController?.abort();
      const controller = new AbortController();
      R.navController = controller;
      const current = stateRef.current;
      const matches = tree.match(url.pathname);
      const sameUrl = urlOf(current.location).href === url.href;

      let initialErrors: Record<string, unknown> | undefined;
      let actionData: unknown;
      let actionRouteId: string | null = null;
      let actionStatus: number | undefined;
      const { body: _b, contentType: _c, url: _u, ...subInfo } = submission ?? ({} as BuiltSubmission);
      const isMutation = !!submission && submission.formMethod !== "GET";

      try {
        if (isMutation) {
          setNavigation({ state: "submitting", location, ...(subInfo as Submission) });
          const res = await callAction(matches, submission!, controller.signal);
          if (id !== R.navId) return;
          if (res.type === "redirect") return followRedirect(res.redirect, true, input.redirects ?? 0);
          actionStatus = res.status;
          actionRouteId = res.routeId;
          if (res.type === "error") {
            const ms = matches ?? notFoundMatches();
            const b = boundaryIndex(ms, ms.findIndex((m) => m.routeId === res.routeId));
            initialErrors = { [ms[b].routeId]: res.error };
          } else actionData = res.data;
        }
        setNavigation(submission ? ({ state: "loading", location, ...(subInfo as Submission) } as Navigation) : ({ state: "loading", location } as Navigation));

        const res = await loadRoutes({
          url,
          current,
          initialErrors,
          submission: isMutation ? (subInfo as Submission) : undefined,
          actionStatus,
          actionResult: actionData,
          force: sameUrl && !isMutation,
          signal: controller.signal,
        });
        if (id !== R.navId) return;
        if ("redirect" in res) return followRedirect(res.redirect, input.historyAction === "PUSH" || isMutation, input.redirects ?? 0);
        // 送信後の遷移で URL が同じなら履歴を積まない
        let historyAction = input.historyAction;
        if (isMutation && historyAction === "PUSH" && sameUrl) historyAction = "REPLACE";
        commit({ ...res, actionData, actionRouteId: actionData === undefined ? null : actionRouteId }, location, historyAction, input.preventScrollReset);
      } catch (e) {
        if (controller.signal.aborted || id !== R.navId) return;
        // サーバーに届かない・形式が違う場合は通常の遷移に任せる
        console.error(e);
        window.location.assign(url.href);
      }
    };

    /** 今のページの loader を呼び直す（fetcher の送信後や revalidate()） */
    const revalidateCurrent = async (extra: Omit<LoadInput, "url" | "current">) => {
      const navAtStart = R.navId;
      setRevalidation("loading");
      try {
        const current = stateRef.current;
        const res = await loadRoutes({ ...extra, url: urlOf(current.location), current });
        // 途中で別の遷移が始まったら捨てる
        if (navAtStart !== R.navId) return;
        if ("redirect" in res) return followRedirect(res.redirect, true, 0);
        commit({ ...res, actionData: stateRef.current.actionData, actionRouteId: stateRef.current.actionRouteId }, stateRef.current.location, null);
      } finally {
        setRevalidation("idle");
      }
    };

    /** fetcher のエラーを、その fetcher を使ったルートの ErrorBoundary に出す */
    const fetcherError = (routeIndex: number, error: unknown) => {
      const current = stateRef.current;
      const b = boundaryIndex(current.matches, routeIndex);
      const id = current.matches[b].routeId;
      const next = { ...current, matches: current.matches.slice(0, b + 1), errors: { ...(current.errors ?? {}), [id]: error } };
      stateRef.current = next;
      React.startTransition(() => setState(next));
    };

    const api: RouterApi = {
      navigate: async (to, opts: NavigateOptions = {}) => {
        if (typeof to === "number") {
          window.history.go(to);
          return;
        }
        const url = new URL(to, window.location.href);
        if (url.origin !== window.location.origin) {
          window.location.assign(url.href);
          return;
        }
        // ハッシュだけの変更は loader を呼ばない
        const cur = stateRef.current.location;
        if (url.hash && url.pathname === cur.pathname && url.search === cur.search && !opts.replace && url.hash !== cur.hash) {
          const location = toLocation(url, opts.state ?? null);
          commit({ matches: stateRef.current.matches, loaderData: stateRef.current.loaderData, errors: stateRef.current.errors }, location, "PUSH", opts.preventScrollReset);
          return;
        }
        await startNavigation({ url, historyAction: opts.replace ? "REPLACE" : "PUSH", state: opts.state, preventScrollReset: opts.preventScrollReset });
      },

      submit: async (target, opts) => {
        const sub = buildSubmission(target, opts);
        if (sub.formMethod === "GET") {
          return startNavigation({ url: sub.url, historyAction: opts.replace ? "REPLACE" : "PUSH", state: opts.state, preventScrollReset: opts.preventScrollReset, submission: sub });
        }
        await startNavigation({ url: sub.url, historyAction: opts.replace ? "REPLACE" : "PUSH", state: opts.state, preventScrollReset: opts.preventScrollReset, submission: sub });
      },

      fetcherLoad: async (key, href, routeIndex) => {
        const url = new URL(href, window.location.href);
        R.fetcherControllers.get(key)?.abort();
        const controller = new AbortController();
        R.fetcherControllers.set(key, controller);
        const prev = fetchersRef.current.get(key) ?? IDLE_FETCHER;
        setFetcher(key, { state: "loading", data: prev.data });
        try {
          const matches = tree.match(url.pathname);
          if (!matches) throw routeErrorResponse(404, "Not Found", `${url.pathname} にマッチするルートがありません`);
          const m = matches[targetIndex(matches, url)];
          const clientLoader = modules[m.routeId]?.clientLoader;
          let value: unknown;
          if (clientLoader) {
            value = await clientLoader({ request: new Request(url.href, { signal: controller.signal }), params: m.params, serverLoader: serverLoaderFor(url, m.routeId, controller.signal) });
          } else {
            value = await serverLoaderFor(url, m.routeId, controller.signal)();
          }
          if (controller.signal.aborted) return;
          setFetcher(key, { state: "idle", data: value });
        } catch (e) {
          if (controller.signal.aborted) return;
          const redir = asRedirect(e);
          setFetcher(key, { state: "idle", data: prev.data });
          if (redir) return followRedirect(redir, true, 0);
          fetcherError(routeIndex, e);
        } finally {
          if (R.fetcherControllers.get(key) === controller) R.fetcherControllers.delete(key);
        }
      },

      fetcherSubmit: async (key, target, opts, routeIndex) => {
        const sub = buildSubmission(target, opts);
        if (sub.formMethod === "GET") return api.fetcherLoad(key, sub.url.pathname + sub.url.search, routeIndex);
        R.fetcherControllers.get(key)?.abort();
        const controller = new AbortController();
        R.fetcherControllers.set(key, controller);
        const { body: _b, contentType: _c, url: _u, ...info } = sub;
        const prev = fetchersRef.current.get(key) ?? IDLE_FETCHER;
        setFetcher(key, { state: "submitting", data: prev.data, ...info });
        try {
          const res = await callAction(tree.match(sub.url.pathname), sub, controller.signal);
          if (controller.signal.aborted) return;
          if (res.type === "redirect") {
            setFetcher(key, { state: "idle", data: undefined });
            return followRedirect(res.redirect, true, 0);
          }
          if (res.type === "error") {
            setFetcher(key, { state: "idle", data: prev.data });
            fetcherError(routeIndex, res.error);
            return;
          }
          // 送信が終わったら今のページの loader を呼び直す。その間は loading
          setFetcher(key, { state: "loading", data: res.data, ...info });
          await revalidateCurrent({ submission: info, actionStatus: res.status, actionResult: res.data });
          if (!controller.signal.aborted) setFetcher(key, { state: "idle", data: res.data });
        } catch (e) {
          if (controller.signal.aborted) return;
          setFetcher(key, { state: "idle", data: prev.data });
          fetcherError(routeIndex, e);
        } finally {
          if (R.fetcherControllers.get(key) === controller) R.fetcherControllers.delete(key);
        }
      },

      fetcherDelete: (key) => {
        R.fetcherControllers.get(key)?.abort();
        R.fetcherControllers.delete(key);
        setFetchers((prev) => {
          if (!prev.has(key)) return prev;
          const next = new Map(prev);
          next.delete(key);
          return next;
        });
      },

      revalidate: () => revalidateCurrent({ force: true }),

      prefetch: (href) => {
        const url = new URL(href, window.location.href);
        if (url.origin !== window.location.origin) return;
        const matches = tree.match(url.pathname);
        if (!matches) return;
        // 新しく描くルートのうち、サーバーの loader だけを持つもの
        const current = stateRef.current;
        const ids = matches
          .filter((m) => {
            const route = byId.get(m.routeId);
            if (!route?.hasLoader || modules[m.routeId]?.clientLoader) return false;
            const prev = current.matches.find((x) => x.routeId === m.routeId);
            return !prev || prev.pathname !== m.pathname || urlOf(current.location).search !== url.search;
          })
          .map((m) => m.routeId);
        if (!ids.length) return;
        const key = dataPath(url, ids);
        const hit = R.prefetch.get(key);
        if (hit && Date.now() - hit.at < PREFETCH_TTL) return;
        const promise = requestData(url, ids);
        promise.catch(() => R.prefetch.delete(key));
        R.prefetch.set(key, { promise, at: Date.now() });
      },

      getBlocker: (key, fn) => {
        R.blockerFns.set(key, fn);
      },
      deleteBlocker: (key) => {
        R.blockerFns.delete(key);
        setBlockers((prev) => {
          if (!prev.has(key)) return prev;
          const next = new Map(prev);
          next.delete(key);
          return next;
        });
      },
    };

    (api as any)._startNavigation = startNavigation;
    (api as any)._loadRoutes = loadRoutes;
    (api as any)._checkBlockers = checkBlockers;
    return api;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 戻る・進む
  React.useEffect(() => {
    const onPop = (e: PopStateEvent) => {
      if (R.ignorePop) {
        R.ignorePop = false;
        return;
      }
      const hs = (e.state ?? {}) as Partial<HistoryState>;
      const delta = (hs.idx ?? 0) - R.idx;
      const url = new URL(window.location.href);
      const location = toLocation(url, hs.usr ?? null, hs.key ?? "default");
      const blocked = (router as any)._checkBlockers(location, "POP", () => {
        R.skipBlockers = true;
        window.history.go(delta);
      });
      if (blocked) {
        // 履歴の位置を元に戻す
        R.ignorePop = true;
        window.history.go(-delta);
        return;
      }
      R.idx = hs.idx ?? 0;
      (window as any).__moadaSaveScroll?.();
      (router as any)._startNavigation({ url, historyAction: "POP", state: hs.usr, key: hs.key ?? "default" });
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [router, R]);

  // 新しいページへ遷移したら先頭（またはハッシュの要素）へ
  React.useLayoutEffect(() => {
    const s = R.pendingScroll;
    if (!s) return;
    R.pendingScroll = null;
    if (s.hash) {
      const el = document.getElementById(decodeURIComponent(s.hash.slice(1)));
      if (el) return el.scrollIntoView();
    }
    if (s.reset) window.scrollTo(0, 0);
  }, [state.location.key, R]);

  // ハイドレーション後に clientLoader を実行する
  React.useEffect(() => {
    if (!initialHydrating) return;
    const current = stateRef.current;
    const url = urlOf(current.location);
    (async () => {
      const loaderData: Record<string, unknown> = { ...current.loaderData };
      const errors: Record<string, unknown> = { ...(current.errors ?? {}) };
      await Promise.all(
        [...initialHydrating].map(async (id) => {
          const i = current.matches.findIndex((m) => m.routeId === id);
          const m = current.matches[i];
          try {
            loaderData[id] = await modules[id].clientLoader!({
              request: new Request(url.href),
              params: m.params,
              serverLoader: async () => {
                if (!byId.get(id)?.hasLoader) throw new Error(`${id} にサーバーの loader がありません`);
                return current.loaderData[id];
              },
            });
          } catch (e) {
            let b = 0;
            for (let j = i; j >= 0; j--)
              if (modules[current.matches[j].routeId]?.ErrorBoundary) {
                b = j;
                break;
              }
            errors[current.matches[b].routeId] ??= e;
          }
        }),
      );
      let end = current.matches.length;
      for (const id of Object.keys(errors)) {
        const i = current.matches.findIndex((m) => m.routeId === id);
        if (i >= 0) end = Math.min(end, i + 1);
      }
      const next = { ...stateRef.current, loaderData, errors: Object.keys(errors).length ? errors : null, matches: current.matches.slice(0, end) };
      stateRef.current = next;
      React.startTransition(() => {
        setState(next);
        setHydrating(null);
      });
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const value = React.useMemo<RouterContextValue>(
    () => ({ state, routes, css, modules, navigation, navigationType, fetchers, blockers, revalidation, hydrating, router, stateScript: raw }),
    [state, routes, css, modules, navigation, navigationType, fetchers, blockers, revalidation, hydrating, router, raw],
  );

  return (
    <RouterContext.Provider value={value}>
      <RouterView />
    </RouterContext.Provider>
  );
}

const UNBLOCKED: Blocker = { state: "unblocked", reset: undefined, proceed: undefined, location: undefined };

/** clientLoader / clientAction の中で投げたリダイレクト */
class RedirectSignal extends Error {
  constructor(public line: RedirectLine) {
    super("redirect");
  }
}
function redirectError(line: RedirectLine) {
  return new RedirectSignal(line);
}
function asRedirect(e: unknown): RedirectLine | null {
  if (e instanceof RedirectSignal) return e.line;
  if (e instanceof Response && e.status >= 300 && e.status < 400 && e.headers.get("location")) {
    return { redirect: e.headers.get("location")!, status: e.status, reload: e.headers.has("x-moada-reload-document"), replace: e.headers.has("x-moada-replace") };
  }
  return null;
}
