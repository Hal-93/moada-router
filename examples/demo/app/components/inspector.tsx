// デモ画面の右下に出す通信ログ。クライアント遷移や送信のたびに、どの loader / action がサーバーで動いたかを見せる
import { useEffect, useRef, useState } from "react";
import { useLocation } from "moada-router";

// t は並べ替え用の時刻（performance.now() と同じ基準）
type Entry =
  | { id: number; t: number; kind: "nav"; path: string }
  | { id: number; t: number; kind: "data" | "action"; path: string; routes: string[]; ms: number; status?: number; bytes: number }
  | { id: number; t: number; kind: "none"; path: string };

const LIMIT = 14;
// 古いものを上、新しいものを下に並べる
const push = (list: Entry[], add: Entry[]) => [...list, ...add].sort((a, b) => a.t - b.t).slice(-LIMIT);

let seq = 0;

function short(id: string) {
  return id.replace(/^routes\//, "");
}

export function Inspector() {
  const location = useLocation();
  const [entries, setEntries] = useState<Entry[]>([]);
  const [open, setOpen] = useState(false);
  // 広い画面では最初から開く（狭い画面では本文に重なるので閉じておく）
  useEffect(() => setOpen(window.innerWidth >= 1280), []);
  // まだ遷移の印と結び付けていない問い合わせ（path と開始時刻）
  const unclaimed = useRef<{ path: string; t: number }[]>([]);
  const first = useRef(true);
  const listRef = useRef<HTMLOListElement>(null);

  // 新しい記録が見えるように、いちばん下までスクロールする
  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" });
  }, [entries, open]);


  // サーバーへの問い合わせ（/__moada/data と /__moada/action）を拾う
  useEffect(() => {
    if (typeof PerformanceObserver === "undefined") return;
    const po = new PerformanceObserver((list) => {
      const add: Entry[] = [];
      for (const e of list.getEntries() as PerformanceResourceTiming[]) {
        const url = new URL(e.name);
        const kind = url.pathname === "/__moada/data" ? "data" : url.pathname === "/__moada/action" ? "action" : null;
        if (!kind) continue;
        const target = new URL(url.searchParams.get("path") ?? "/", window.location.origin);
        const routes = target.searchParams.get("_routes")?.split(",").filter(Boolean) ?? [];
        target.searchParams.delete("_routes");
        if (kind === "data") unclaimed.current.push({ path: target.pathname + target.search, t: e.startTime });
        add.push({
          id: ++seq,
          t: e.startTime,
          kind,
          path: target.pathname + target.search,
          routes,
          ms: e.duration,
          status: (e as PerformanceResourceTiming & { responseStatus?: number }).responseStatus,
          bytes: e.encodedBodySize || e.transferSize,
        });
      }
      if (add.length) setEntries((s) => push(s, add));
    });
    po.observe({ type: "resource", buffered: false });
    return () => po.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 画面遷移を記録し、サーバーに問い合わせなかった遷移には「通信なし」を出す
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const path = location.pathname + location.search;
    const now = performance.now();
    // データを取りに行く遷移は、取り終えてから URL が変わる。少し待ってから、この遷移の問い合わせを探す
    const t = setTimeout(() => {
      const mine = unclaimed.current.filter((u) => u.path === path && u.t > now - 15000);
      unclaimed.current = [];
      if (mine.length) {
        // 遷移の印は、その遷移で出た問い合わせの直前に置く
        const start = Math.min(...mine.map((u) => u.t));
        setEntries((s) => push(s, [{ id: ++seq, t: start - 0.001, kind: "nav", path }]));
      } else {
        setEntries((s) => push(s, [
          { id: ++seq, t: now - 0.001, kind: "nav", path },
          { id: ++seq, t: now, kind: "none", path },
        ]));
      }
    }, 300);
    return () => clearTimeout(t);
  }, [location.key]);

  return (
    <aside className="fixed right-4 bottom-4 z-30 hidden w-[22rem] overflow-hidden rounded-xl border border-white/12 bg-ink-900/95 shadow-2xl shadow-black/60 backdrop-blur-xl lg:block" aria-label="通信ログ">
      <button type="button" onClick={() => setOpen((o) => !o)} className="flex w-full items-center gap-2 border-b border-white/8 px-4 py-2.5 text-left">
        <span className="size-1.5 rounded-full bg-emerald-400" />
        <span className="font-mono text-[11px] tracking-wider text-mist/80 uppercase">Network</span>
        <span className="text-[11px] text-mist/50">サーバーで動いた loader / action</span>
        <span className="ml-auto text-xs text-mist/50">{open ? "−" : "+"}</span>
      </button>
      {open ? (
        <ol ref={listRef} id="inspector" className="max-h-72 space-y-1 overflow-y-auto p-2 font-mono text-[11px]">
          {entries.length === 0 ? (
            <li className="px-2 py-3 text-mist/55">左のメニューで別のデモへ移ったり、フォームを送ったりすると、ここに記録されます。</li>
          ) : null}
          {entries.map((e) =>
            e.kind === "nav" ? (
              <li key={e.id} className="flex items-center gap-2 px-2 pt-2 text-mist/50">
                <span>→</span>
                <span className="truncate">{e.path}</span>
              </li>
            ) : e.kind === "none" ? (
              <li key={e.id} className="rounded-md bg-emerald-400/[0.07] px-2 py-1.5 text-emerald-300">
                通信なし：必要な loader がないので、サーバーに問い合わせませんでした
              </li>
            ) : (
              <li key={e.id} className="rounded-md bg-white/[0.03] px-2 py-1.5">
                <div className="flex items-center gap-2">
                  <span className={`rounded px-1 text-[10px] font-semibold ${e.kind === "action" ? "bg-amber-300/15 text-amber-200" : "bg-brand-500/20 text-brand-300"}`}>
                    {e.kind === "action" ? "POST" : "GET"}
                  </span>
                  <span className="truncate text-mist/80">{e.path}</span>
                  <span className="ml-auto shrink-0 text-mist/55 tabular-nums">{e.ms.toFixed(1)} ms</span>
                </div>
                <div className="mt-1 flex flex-wrap gap-1">
                  {e.kind === "action" ? (
                    <span className="text-mist/60">action を実行</span>
                  ) : e.routes.length ? (
                    e.routes.map((r) => (
                      <span key={r} className="rounded bg-white/[0.05] px-1 text-mist/70">
                        {short(r)}
                      </span>
                    ))
                  ) : (
                    <span className="text-mist/60">loader（すべて）</span>
                  )}
                  {e.bytes ? <span className="ml-auto text-mist/45">{(e.bytes / 1024).toFixed(1)} KB</span> : null}
                </div>
              </li>
            ),
          )}
        </ol>
      ) : null}
    </aside>
  );
}
