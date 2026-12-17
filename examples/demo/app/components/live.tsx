// ヒーローの右側：このサーバーに実際に問い合わせて、応答時間を折れ線で見せるパネル
import { useEffect, useRef, useState } from "react";

const POINTS = 40;

type Sample = { ms: number; at: string };

export function LivePanel() {
  const [samples, setSamples] = useState<Sample[]>([]);
  const [paused, setPaused] = useState(false);
  const busy = useRef(false);

  useEffect(() => {
    if (paused) return;
    let alive = true;
    const tick = async () => {
      if (busy.current || document.hidden) return;
      busy.current = true;
      const t0 = performance.now();
      try {
        const res = await fetch(`/api/time?t=${Date.now()}`, { cache: "no-store" });
        const { now } = (await res.json()) as { now: string };
        const ms = performance.now() - t0;
        if (alive) setSamples((s) => [...s.slice(-(POINTS - 1)), { ms, at: now }]);
      } catch {
        // サーバーが止まっているときは何もしない
      } finally {
        busy.current = false;
      }
    };
    tick();
    const id = setInterval(tick, 700);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [paused]);

  const last = samples.at(-1);
  const sorted = [...samples].map((s) => s.ms).sort((a, b) => a - b);
  const median = sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0;
  const max = Math.max(4, ...samples.map((s) => s.ms)) * 1.15;
  const w = 320;
  const h = 96;
  // 右端を最新にして、左へ流れていくように描く
  const offset = POINTS - samples.length;
  const pts = samples.map((s, i) => [((i + offset) / (POINTS - 1)) * w, h - (s.ms / max) * h] as const);
  const line = pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join(" ");
  const area = pts.length ? `${line} L${pts.at(-1)![0].toFixed(1)} ${h} L${pts[0][0].toFixed(1)} ${h} Z` : "";

  return (
    <div className="relative">
      <div className="absolute -inset-6 -z-10 rounded-[2rem] bg-brand-500/20 blur-3xl" />
      <div className="overflow-hidden rounded-2xl border border-white/12 bg-ink-900/85 shadow-2xl shadow-black/60 backdrop-blur">
        {/* ウィンドウの枠 */}
        <div className="flex items-center gap-2 border-b border-white/8 bg-white/[0.02] px-4 py-3">
          <span className="size-2.5 rounded-full bg-white/15" />
          <span className="size-2.5 rounded-full bg-white/15" />
          <span className="size-2.5 rounded-full bg-white/15" />
          <span className="ml-3 flex-1 truncate rounded-md bg-white/[0.04] px-3 py-1 font-mono text-[11px] text-mist/60">GET /api/time</span>
          <span className="flex items-center gap-1.5 font-mono text-[10px] tracking-wider text-emerald-300 uppercase">
            <span className={`size-1.5 rounded-full bg-emerald-400 ${paused ? "" : "animate-pulse"}`} />
            {paused ? "paused" : "live"}
          </span>
        </div>

        <div className="p-5">
          <p className="text-xs text-mist/60">このサーバーまでの往復時間</p>
          <div className="mt-1 flex items-baseline gap-2">
            <span id="live-ms" className="font-display text-5xl font-semibold text-mist tabular-nums">
              {last ? last.ms.toFixed(1) : "—"}
            </span>
            <span className="font-display text-xl text-brand-300">ms</span>
            <span className="ml-auto text-right font-mono text-[11px] leading-tight text-mist/55">
              中央値 {median ? median.toFixed(1) : "—"} ms
              <br />
              {samples.length} 回計測
            </span>
          </div>

          <svg viewBox={`0 0 ${w} ${h}`} className="mt-4 h-24 w-full overflow-visible" preserveAspectRatio="none" aria-hidden="true">
            <defs>
              <linearGradient id="live-area" x1="0" x2="0" y1="0" y2="1">
                <stop offset="0" stopColor="#6aa9ac" stopOpacity="0.45" />
                <stop offset="1" stopColor="#6aa9ac" stopOpacity="0" />
              </linearGradient>
            </defs>
            {[0.25, 0.5, 0.75].map((f) => (
              <line key={f} x1="0" x2={w} y1={h * f} y2={h * f} stroke="white" strokeOpacity="0.05" />
            ))}
            {area && <path d={area} fill="url(#live-area)" />}
            {line && <path d={line} fill="none" stroke="#8cc3c4" strokeWidth="1.75" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />}
            {pts.length > 0 && <circle cx={pts.at(-1)![0]} cy={pts.at(-1)![1]} r="3.5" fill="#e9fffe" />}
          </svg>

          <div className="mt-4 grid grid-cols-3 gap-2 text-center">
            {[
              ["Rust", "HTTP 処理"],
              ["V8", "並列 SSR"],
              ["0 KB", "Node.js"],
            ].map(([k, v]) => (
              <div key={k} className="rounded-lg border border-white/8 bg-white/[0.02] px-2 py-2.5">
                <p className="font-display text-base font-semibold text-mist">{k}</p>
                <p className="text-[10px] text-mist/55">{v}</p>
              </div>
            ))}
          </div>

          <div className="mt-4 flex items-center justify-between font-mono text-[10.5px] text-mist/50">
            <span className="truncate">{last ? `server time ${last.at.slice(11, 23)}` : "計測を始めています…"}</span>
            <button type="button" onClick={() => setPaused((p) => !p)} className="rounded px-1.5 py-0.5 text-mist/60 transition hover:bg-white/5 hover:text-mist">
              {paused ? "再開" : "一時停止"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
