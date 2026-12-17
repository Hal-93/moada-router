import { Link, Outlet, useLocation } from "moada-router";
import { animate } from "animejs";
import { useEffect, useRef } from "react";
import { STEPS, findStep } from "../tutorial";
import { prefersReducedMotion } from "../lib/motion";

export default function Tutorial() {
  const { pathname } = useLocation();
  const current = findStep(pathname.split("/")[2] ?? "");
  const fill = useRef<HTMLSpanElement>(null);
  const total = STEPS.reduce((n, s) => n + s.minutes, 0);

  // 進み具合の線を、今の手順まで伸ばす
  useEffect(() => {
    if (!fill.current) return;
    const pct = current < 0 ? 0 : ((current + 0.5) / STEPS.length) * 100;
    if (prefersReducedMotion()) fill.current.style.height = `${pct}%`;
    else animate(fill.current, { height: `${pct}%`, duration: 900, ease: "outExpo" });
  }, [current]);

  return (
    <div className="mx-auto grid max-w-6xl gap-10 px-4 py-12 lg:grid-cols-[16rem_1fr]">
      <aside className="lg:sticky lg:top-24 lg:self-start">
        <Link to="/tutorial" className="font-display text-xs font-semibold tracking-[0.3em] text-brand-300 uppercase">
          Tutorial
        </Link>
        <p className="mt-1 text-xs text-mist/55">全 {STEPS.length} ステップ・約 {total} 分</p>
        <nav className="relative mt-6">
          <span className="absolute top-2 bottom-2 left-[11px] w-px bg-white/10" />
          <span ref={fill} className="absolute top-2 left-[11px] w-px bg-gradient-to-b from-brand-300 to-brand-600 shadow-[0_0_12px] shadow-brand-400" style={{ height: 0 }} />
          <ol className="relative space-y-1" data-anim="group">
            {STEPS.map((s, i) => {
              const state = i < current ? "done" : i === current ? "now" : "todo";
              return (
                <li key={s.slug}>
                  <Link
                    to={`/tutorial/${s.slug}`}
                    prefetch="intent"
                    className={`group flex items-center gap-3 rounded-lg py-1.5 pr-2 text-sm transition ${state === "now" ? "text-mist" : "text-mist/65 hover:text-mist/90"}`}
                  >
                    <span
                      className={`grid size-[23px] shrink-0 place-items-center rounded-full border font-mono text-[10px] transition ${
                        state === "now"
                          ? "border-brand-300 bg-brand-600 text-white shadow-[0_0_16px] shadow-brand-400/70"
                          : state === "done"
                            ? "border-brand-600 bg-ink-950 text-brand-300"
                            : "border-white/15 bg-ink-950 text-mist/55 group-hover:border-white/30"
                      }`}
                    >
                      {state === "done" ? "✓" : i + 1}
                    </span>
                    {s.title}
                  </Link>
                </li>
              );
            })}
          </ol>
        </nav>
      </aside>
      <section className="min-w-0">
        <Outlet />
      </section>
    </div>
  );
}
