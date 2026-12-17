// Cloudflare Workers で MoadaRouter のアプリを動かす入口。
//
// `moada build --target workers` が build/worker.js を作り、その中でこれを使う。
// Rust のサーバー（moada start）がしていること（ルートの照合、リクエストの受け渡し、応答の組み立て）を
// JavaScript で行う。静的ファイル（build/client）は Workers Static Assets が先に返すので、ここには来ない。
import { createRequestHandler, type HandlerResult, type Payload } from "./server";
import { RouteTree } from "./matcher";
import type { RouteManifestEntry, RouteMatch, RouteModule } from "./types";

/** リクエスト本文の上限（moada start と同じ 16MB） */
const MAX_BODY = 16 << 20;

type Options = Parameters<typeof createRequestHandler>[0];

// react-dom/server.node は setImmediate を使う。nodejs_compat がなくても動くようにする
const g = globalThis as any;
g.setImmediate ??= (cb: (...a: unknown[]) => void, ...args: unknown[]) => setTimeout(cb, 0, ...args);

export function createWorkerHandler(opts: Options) {
  const handler = createRequestHandler(opts);
  const tree = new RouteTree(opts.routes as RouteManifestEntry[]);
  const encoder = new TextEncoder();

  const worker = {
    async fetch(request: Request, env: Record<string, unknown> = {}): Promise<Response> {
      exposeEnv(env);
      const url = new URL(request.url);
      selfFetch(url.origin, env, worker.fetch);

      // data / action はブラウザのクライアント遷移、それ以外はドキュメント
      let kind: Payload["kind"] = "document";
      let target = url.pathname + url.search;
      if (url.pathname === "/__moada/data" || url.pathname === "/__moada/action") {
        kind = url.pathname === "/__moada/data" ? "data" : "action";
        target = url.searchParams.get("path") ?? "/";
      }
      if (!target.startsWith("/") || target.startsWith("//")) return text(400, "Bad Request");

      const pathname = target.split(/[?#]/)[0] || "/";
      // 照合する側がセグメントごとにデコードする（Rust の moada-core と同じ）
      const found = tree.match(pathname);
      const matches: RouteMatch[] = found ?? [{ routeId: "root", params: {}, pathname: "/" }];

      let body: Uint8Array | null = null;
      if (request.method !== "GET" && request.method !== "HEAD") {
        const size = Number(request.headers.get("content-length") ?? 0);
        if (size > MAX_BODY) return text(413, "Payload Too Large");
        body = new Uint8Array(await request.arrayBuffer());
        if (body.byteLength > MAX_BODY) return text(413, "Payload Too Large");
      }

      const payload: Payload = {
        kind,
        method: request.method,
        url: url.origin + target,
        headers: [...request.headers],
        matches,
        notFound: !found,
      };

      let res: HandlerResult;
      try {
        res = await handler.request(payload, body);
      } catch (e: any) {
        console.error(e?.stack ?? String(e));
        return text(500, "Internal Server Error");
      }
      return toResponse(res, request.method === "HEAD", encoder);
    },
  };
  return worker;
}

type Assets = { fetch(request: Request): Promise<Response> };
const origins = new Set<string>();
let ownFetch: ((request: Request, env: Record<string, unknown>) => Promise<Response>) | null = null;
let ownEnv: Record<string, unknown> = {};

/**
 * loader の中で自分のサイトを fetch したとき（例: fetch(new URL("/api/time", request.url))）は、
 * ネットワークに出ずにこの Worker（静的ファイルなら Static Assets）で直接答える
 */
function selfFetch(origin: string, env: Record<string, unknown>, handler: typeof ownFetch) {
  origins.add(origin);
  ownEnv = env;
  if (ownFetch) return;
  ownFetch = handler;
  const original = globalThis.fetch.bind(globalThis);
  globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input as RequestInfo, init);
    if (!origins.has(new URL(request.url).origin)) return original(request);
    const assets = ownEnv.ASSETS as Assets | undefined;
    if (assets && request.method === "GET") {
      const res = await assets.fetch(request.clone());
      if (res.status !== 404) return res;
    }
    return ownFetch!(request, ownEnv);
  };
}

function toResponse(res: HandlerResult, head: boolean, encoder: TextEncoder): Response {
  const headers = new Headers();
  for (const [k, v] of res.headers) headers.append(k, v);
  const init = { status: res.status, headers };
  // 204 / 304 などは本文を持てない
  const noBody = head || res.status === 204 || res.status === 304 || (res.status >= 100 && res.status < 200);

  if (!("pump" in res)) return new Response(noBody ? null : (res.body as BodyInit | null), init);
  if (noBody) return new Response(null, init);

  // React が書き出した断片を、届いた順にそのまま流す
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      res
        .pump((chunk) => controller.enqueue(typeof chunk === "string" ? encoder.encode(chunk) : chunk))
        .then(
          () => controller.close(),
          (e) => {
            console.error(e?.stack ?? String(e));
            controller.error(e);
          },
        );
    },
  });
  return new Response(stream, init);
}

/** wrangler の vars / secrets（文字列のもの）を process.env からも読めるようにする */
function exposeEnv(env: Record<string, unknown>) {
  const proc = (g.process ??= {});
  const target = (proc.env ??= {});
  for (const [k, v] of Object.entries(env)) if (typeof v === "string") target[k] = v;
}

function text(status: number, body: string) {
  return new Response(body, { status, headers: { "content-type": "text/plain; charset=utf-8" } });
}

export type { RouteModule };
