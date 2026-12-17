// ルートのマッチングとパスの解決。サーバー側は Rust（moada-core）が同じ規則でマッチする。
// ブラウザ側は遷移前に「どのルートの loader を呼ぶか」を決めるのに使う。
import type { RouteManifestEntry, RouteMatch } from "./types";

type Seg = { kind: "static"; value: string } | { kind: "param"; name: string } | { kind: "splat" };
type Branch = { segs: Seg[]; score: number; order: number; chain: { id: string; consumed: number; splat: boolean }[] };

const STATIC = 10;
const DYNAMIC = 3;
const EMPTY = 1;
const INDEX = 2;
const SPLAT_PENALTY = -2;

function parseSeg(p: string): Seg {
  if (p === "*") return { kind: "splat" };
  if (p.startsWith(":")) return { kind: "param", name: p.slice(1) };
  return { kind: "static", value: p };
}

/** `:lang?/docs` → [`:lang/docs`, `docs`] */
function explodeOptional(parts: [string, number][]): [string, number][][] {
  let acc: [string, number][][] = [[]];
  for (const [p, owner] of parts) {
    if (p.endsWith("?")) {
      const req = p.slice(0, -1);
      acc = acc.flatMap((v) => [[...v, [req, owner] as [string, number]], v]);
    } else acc = acc.map((v) => [...v, [p, owner]]);
  }
  return acc;
}

export class RouteTree {
  private branches: Branch[] = [];

  constructor(routes: RouteManifestEntry[]) {
    const children = new Map<string | null, RouteManifestEntry[]>();
    for (const r of routes) {
      const k = r.parentId ?? null;
      if (!children.has(k)) children.set(k, []);
      children.get(k)!.push(r);
    }
    const walk = (route: RouteManifestEntry, parentParts: [string, number][], parentChain: string[]) => {
      const pos = parentChain.length;
      const parts = [...parentParts];
      if (route.path) for (const s of route.path.split("/")) if (s) parts.push([s, pos]);
      const chain = [...parentChain, route.id];
      for (const k of children.get(route.id) ?? []) walk(k, parts, chain);
      if (route.path == null && !route.index) return;
      for (const variant of explodeOptional(parts)) {
        const segs = variant.map(([p]) => parseSeg(p));
        const hasSplat = segs.some((s) => s.kind === "splat");
        let score = segs.length + 1 + EMPTY + (hasSplat ? SPLAT_PENALTY : 0) + (route.index ? INDEX : 0);
        for (const s of segs) score += s.kind === "static" ? STATIC : s.kind === "param" ? DYNAMIC : 0;
        const items = chain.map((id, cpos) => {
          const owned = segs.filter((_, i) => variant[i][1] <= cpos);
          return { id, splat: owned.some((s) => s.kind === "splat"), consumed: owned.filter((s) => s.kind !== "splat").length };
        });
        this.branches.push({ segs, score, order: this.branches.length, chain: items });
      }
    };
    for (const root of children.get(null) ?? []) walk(root, [], []);
    this.branches.sort((a, b) => b.score - a.score || a.order - b.order);
  }

  /** `pathname` にマッチするルートを外側から順に返す。マッチしなければ null */
  match(pathname: string): RouteMatch[] | null {
    const raw = pathname.split("/").filter(Boolean);
    const decoded = raw.map(safeDecode);
    for (const b of this.branches) {
      const params = matchSegments(b.segs, decoded);
      if (!params) continue;
      return b.chain.map((c) => ({
        routeId: c.id,
        params: { ...params },
        pathname: "/" + raw.slice(0, c.splat ? raw.length : c.consumed).join("/"),
      }));
    }
    return null;
  }
}

function matchSegments(segs: Seg[], decoded: string[], caseSensitive = false): Record<string, string> | null {
  const params: Record<string, string> = {};
  let i = 0;
  for (const seg of segs) {
    if (seg.kind === "splat") {
      params["*"] = decoded.slice(i).join("/");
      return params;
    }
    if (i >= decoded.length) return null;
    if (seg.kind === "static") {
      const ok = caseSensitive ? decoded[i] === seg.value : decoded[i].toLowerCase() === seg.value.toLowerCase();
      if (!ok) return null;
    } else params[seg.name] = decoded[i];
    i++;
  }
  return i === decoded.length ? params : null;
}

function safeDecode(s: string) {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

// ---------- matchPath / generatePath ----------

export type PathPattern = { path: string; caseSensitive?: boolean; end?: boolean };
export type PathMatch = { params: Record<string, string | undefined>; pathname: string; pattern: PathPattern };

/** React Router の matchPath と同じ。`end: false` なら前方一致 */
export function matchPath(pattern: string | PathPattern, pathname: string): PathMatch | null {
  const p: PathPattern = typeof pattern === "string" ? { path: pattern, caseSensitive: false, end: true } : { end: true, ...pattern };
  const raw = pathname.split("/").filter(Boolean);
  const decoded = raw.map(safeDecode);
  const parts = p.path.split("/").filter(Boolean).map((s) => [s, 0] as [string, number]);
  for (const variant of explodeOptional(parts)) {
    const segs = variant.map(([s]) => parseSeg(s));
    const hasSplat = segs.some((s) => s.kind === "splat");
    const n = hasSplat ? decoded.length : p.end ? decoded.length : Math.min(segs.length, decoded.length);
    if (!hasSplat && !p.end && segs.length > decoded.length) continue;
    const params = matchSegments(segs, decoded.slice(0, n), p.caseSensitive);
    if (params) {
      const used = hasSplat ? segs.length - 1 : segs.length;
      return { params, pathname: "/" + raw.slice(0, hasSplat ? raw.length : used).join("/"), pattern: p };
    }
  }
  return null;
}

/** `/users/:id` と { id: "1" } から `/users/1` を作る */
export function generatePath(path: string, params: Record<string, string | number | undefined | null> = {}) {
  const out = path
    .split("/")
    .map((seg) => {
      if (seg === "*") return params["*"] == null ? "" : String(params["*"]);
      const m = /^:([\w-]+)(\?)?$/.exec(seg);
      if (!m) return seg;
      const v = params[m[1]];
      if (v == null) {
        if (m[2]) return null;
        throw new Error(`generatePath: パラメータ "${m[1]}" がありません`);
      }
      return encodeURIComponent(String(v));
    })
    .filter((s) => s !== null)
    .join("/");
  return out.replace(/\/{2,}/g, "/") || "/";
}

// ---------- 相対パスの解決 ----------

export type Path = { pathname: string; search: string; hash: string };

export function parsePath(to: string): Partial<Path> {
  const out: Partial<Path> = {};
  let rest = to;
  const h = rest.indexOf("#");
  if (h >= 0) {
    out.hash = rest.slice(h);
    rest = rest.slice(0, h);
  }
  const q = rest.indexOf("?");
  if (q >= 0) {
    out.search = rest.slice(q);
    rest = rest.slice(0, q);
  }
  if (rest) out.pathname = rest;
  return out;
}

function resolvePathname(relative: string, from: string) {
  const segs = from.replace(/\/+$/, "").split("/");
  for (const s of relative.split("/")) {
    if (s === "..") {
      if (segs.length > 1) segs.pop();
    } else if (s !== "." && s !== "") segs.push(s);
  }
  return segs.length > 1 ? segs.join("/") : "/";
}

/**
 * React Router の resolveTo と同じ。`relative: "route"`（既定）では `..` が親ルートへ戻る。
 * `routePathnames` は外側から現在のルートまでの、各ルートのパス
 */
export function resolveTo(to: string | Partial<Path>, routePathnames: string[], currentPathname: string, relative: "route" | "path" = "route"): Path {
  // よくある「/ から始まる、. や // を含まないパス」は解決するまでもない
  if (typeof to === "string" && to.startsWith("/") && !to.includes("/.") && !to.includes("//")) {
    const p = parsePath(to);
    return { pathname: p.pathname ?? "/", search: p.search && p.search !== "?" ? p.search : "", hash: p.hash && p.hash !== "#" ? p.hash : "" };
  }
  const t = typeof to === "string" ? parsePath(to) : { ...to };
  const isEmpty = to === "" || t.pathname === "" || t.pathname === undefined;
  let from: string;
  let pathname = t.pathname ?? "";
  if (isEmpty) {
    from = currentPathname;
    pathname = currentPathname;
  } else if (pathname.startsWith("/")) {
    from = "/";
  } else {
    const levels = [...new Set(routePathnames)];
    let idx = levels.length - 1;
    if (relative === "route") {
      const segs = pathname.split("/");
      while (segs[0] === "..") {
        segs.shift();
        idx -= 1;
      }
      pathname = segs.join("/");
      from = idx >= 0 ? levels[idx] : "/";
    } else from = levels[idx] ?? "/";
  }
  const resolved = pathname.startsWith("/") ? resolvePathname(pathname.slice(1), "/") : resolvePathname(pathname, from);
  // 末尾のスラッシュは保つ
  const keepSlash = (pathname.endsWith("/") && resolved !== "/") || ((pathname === "." || pathname === "./") && from.endsWith("/"));
  return {
    pathname: keepSlash && !resolved.endsWith("/") ? resolved + "/" : resolved,
    search: t.search && t.search !== "?" ? t.search : "",
    hash: t.hash && t.hash !== "#" ? t.hash : "",
  };
}

export const createPath = ({ pathname = "/", search = "", hash = "" }: Partial<Path>) => pathname + search + hash;
