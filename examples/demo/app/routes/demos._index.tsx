import { Link } from "moada-router";
import { DEMOS } from "./demos";
import { trackGlow } from "../lib/motion";

export const meta = () => [{ title: "デモ | MoadaRouter" }];

export default function DemoIndex() {
  return (
    <div>
      <div data-anim="group">
        <p className="font-mono text-xs tracking-[0.3em] text-brand-300 uppercase">Playground</p>
        <h1 className="mt-3 font-display text-4xl font-semibold tracking-tight text-mist sm:text-5xl">触って確かめる</h1>
        <p className="mt-4 max-w-2xl leading-relaxed text-mist/70">
          どれも React Router v7 と同じ API で書いたルートで、このサーバーで実際に動いています。各デモの下の「このデモのコード」で中身を、右下の Network でサーバーとのやり取りを見られます。
        </p>
      </div>
      <div data-anim="group" className="mt-10 grid gap-4 sm:grid-cols-2">
        {DEMOS.map((d, i) => (
          <Link
            key={d.to}
            to={d.to}
            prefetch="intent"
            onMouseMove={trackGlow}
            className="glow-card group relative overflow-hidden rounded-2xl border border-white/10 bg-white/[0.025] p-6 transition hover:-translate-y-0.5 hover:border-white/20"
          >
            <div className={`absolute -top-16 -right-16 size-40 rounded-full bg-gradient-to-br ${d.tone} to-transparent blur-2xl transition group-hover:scale-125`} />
            <div className="flex items-center gap-3">
              <span className={`grid size-11 place-items-center rounded-xl bg-gradient-to-br ${d.tone} to-white/[0.02] text-lg text-mist ring-1 ring-white/10`}>{d.icon}</span>
              <span className="font-mono text-xs text-mist/45">{String(i + 1).padStart(2, "0")}</span>
            </div>
            <h2 className="mt-5 text-lg font-semibold text-mist">
              {d.title} <span className="inline-block text-brand-300 transition group-hover:translate-x-1">→</span>
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-mist/70">{d.learn}</p>
            <p className="mt-4 font-mono text-[11px] text-mist/50">{d.desc}</p>
          </Link>
        ))}
      </div>
    </div>
  );
}
