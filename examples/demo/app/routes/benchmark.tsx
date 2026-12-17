import { animate, stagger } from "animejs";
import { Link } from "moada-router";
import { BENCH } from "../bench-data";
import { countUp, onView, useAnime } from "../lib/motion";

export const meta = () => [{ title: "ベンチマーク | MoadaRouter" }];

const one = BENCH[0];
const best = BENCH[BENCH.length - 1];

export default function Benchmark() {
  const ref = useAnime((root) => {
    const big = root.querySelector<HTMLElement>("[data-big]");
    if (big) countUp(big, best.rps, { duration: 2200 });
    const p99 = root.querySelector<HTMLElement>("[data-p99]");
    if (p99) countUp(p99, best.p99, { duration: 2200, decimals: 2 });
    animate(root.querySelectorAll("[data-ring]"), { scale: { from: 0.6, to: 1.6 }, opacity: { from: 0.6, to: 0 }, duration: 2400, delay: stagger(800), loop: true, ease: "outQuad" });

    const stops = [...root.querySelectorAll<HTMLElement>("[data-chart]")].map((chart) =>
      onView(chart, () => {
        chart.querySelectorAll<HTMLElement>("[data-w]").forEach((bar, i) => {
          animate(bar, { width: { from: "0%", to: `${bar.dataset.w}%` }, duration: 1600, delay: 150 + i * 180, ease: "outExpo" });
        });
        chart.querySelectorAll<HTMLElement>("[data-n]").forEach((el, i) => {
          countUp(el, Number(el.dataset.n), { decimals: Number(el.dataset.decimals ?? 0), duration: 1600, delay: 150 + i * 180 });
        });
      }),
    );
    return () => stops.forEach((s) => s());
  });

  const maxIndex = Math.max(...BENCH.map((b) => b.rpsIndex));
  const maxP99 = Math.max(...BENCH.map((b) => b.p99));

  return (
    <main ref={ref} className="mx-auto max-w-5xl px-4 py-16">
      <section className="relative overflow-hidden rounded-3xl border border-white/10 bg-gradient-to-br from-brand-600/25 via-ink-900 to-ink-950 px-8 py-16 text-center">
        <div className="grid-bg absolute inset-0 opacity-60" />
        <div className="pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2">
          {[0, 1, 2].map((i) => (
            <span key={i} data-ring className="absolute top-1/2 left-1/2 size-72 -translate-x-1/2 -translate-y-1/2 rounded-full border border-brand-400/40 opacity-0" />
          ))}
        </div>
        <div className="relative">
          <p className="font-mono text-xs tracking-[0.3em] text-brand-300 uppercase">Throughput</p>
          <p className="mt-6 font-display text-7xl font-semibold tracking-tight text-mist tabular-nums sm:text-8xl">
            <span data-big>{best.rps.toLocaleString("en-US")}</span>
            <span className="ml-3 text-3xl text-brand-300">req/s</span>
          </p>
          <p className="mt-4 text-lg text-mist/72">
            1 秒あたりに返せるページ数。99% の応答が <span data-p99 className="font-display text-3xl font-semibold text-brand-300">{best.p99}</span> ms 以内に返ります。
          </p>
        </div>
      </section>

      <section data-chart className="mt-10 rounded-2xl border border-white/10 bg-ink-900/50 p-8">
        <h2 className="font-display text-2xl font-semibold tracking-wide text-mist">1 秒あたりに返せるページ数</h2>
        <p className="mt-1 text-sm text-mist/60">ワーカーを増やすほど、そのまま伸びます</p>
        <div className="mt-8 space-y-6">
          {BENCH.map((b, i) => (
            <Row key={`d-${b.name}`} name={`データ付きのページ・${b.name}`} value={b.rps} unit="req/s" pct={(b.rps / maxIndex) * 100} strong={i > 0} />
          ))}
          {BENCH.map((b, i) => (
            <Row key={`s-${b.name}`} name={`トップページ・${b.name}`} value={b.rpsIndex} unit="req/s" pct={(b.rpsIndex / maxIndex) * 100} strong={i > 0} />
          ))}
        </div>
      </section>

      <section data-chart className="mt-6 rounded-2xl border border-white/10 bg-ink-900/50 p-8">
        <h2 className="font-display text-2xl font-semibold tracking-wide text-mist">応答時間（ms、短いほど速い）</h2>
        <div className="mt-8 space-y-6">
          {BENCH.map((b) => (
            <Row key={`p50-${b.name}`} name={`中央値・${b.name}`} value={b.p50} unit="ms" decimals={2} pct={(b.p50 / maxP99) * 100} strong={false} />
          ))}
          {BENCH.map((b, i) => (
            <Row key={`p99-${b.name}`} name={`p99・${b.name}`} value={b.p99} unit="ms" decimals={2} pct={(b.p99 / maxP99) * 100} strong={i > 0} />
          ))}
        </div>
      </section>

      <p className="mt-6 text-center text-xs text-mist/45">
        測定環境：Apple M5 Pro、同時接続 64、10 秒間、ストリーミング SSR（{one.name} と {best.name}）
      </p>

      <div data-anim className="mt-12 text-center">
        <Link to="/tutorial" prefetch="intent" className="inline-block rounded-lg bg-brand-600 px-6 py-3 text-sm font-semibold text-white shadow-[0_0_40px_-8px] shadow-brand-500 transition hover:bg-brand-500">
          この速さを自分のアプリで →
        </Link>
      </div>
    </main>
  );
}

function Row({ name, value, unit, pct, strong, decimals = 0 }: { name: string; value: number; unit: string; pct: number; strong: boolean; decimals?: number }) {
  return (
    <div>
      <div className="flex items-baseline justify-between gap-4 text-sm">
        <span className={strong ? "text-mist" : "text-mist/70"}>{name}</span>
        <span className="font-mono text-mist/85 tabular-nums">
          <span data-n={value} data-decimals={decimals}>
            {value.toLocaleString("en-US", { minimumFractionDigits: decimals })}
          </span>{" "}
          <span className="text-mist/55">{unit}</span>
        </span>
      </div>
      <div className="mt-2 h-3.5 overflow-hidden rounded-full bg-white/5">
        <div
          data-w={pct}
          className={`h-full rounded-full ${strong ? "bg-gradient-to-r from-brand-600 via-brand-400 to-brand-300 shadow-[0_0_20px] shadow-brand-400/50" : "bg-brand-600/50"}`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}
