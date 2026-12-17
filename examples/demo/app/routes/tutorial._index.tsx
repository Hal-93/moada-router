import { Link } from "moada-router";
import { STEPS } from "../tutorial";
import { trackGlow } from "../lib/motion";

export const meta = () => [{ title: "チュートリアル | MoadaRouter" }];

export default function TutorialIndex() {
  return (
    <div>
      <div data-anim="group">
        <p className="font-mono text-xs tracking-[0.3em] text-brand-300 uppercase">Tutorial</p>
        <h1 className="mt-3 font-display text-5xl font-semibold tracking-tight text-mist">MoadaRouter をはじめよう</h1>
        <p className="mt-4 max-w-2xl leading-relaxed text-mist/72">
          プロジェクトの作成から、ページの追加、データの読み書き、ストリーミング、本番での起動まで。各ステップには、このサイトで実際に動くデモへのリンクがあります。
        </p>
        <div className="mt-8">
          <Link to={`/tutorial/${STEPS[0].slug}`} prefetch="intent" className="inline-block rounded-lg bg-brand-600 px-5 py-3 text-sm font-semibold text-white transition hover:bg-brand-500">
            ステップ 1 から始める →
          </Link>
        </div>
      </div>
      <ol data-anim="group" className="mt-14 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {STEPS.map((s, i) => (
          <li key={s.slug}>
            <Link
              to={`/tutorial/${s.slug}`}
              prefetch="intent"
              onMouseMove={trackGlow}
              className="glow-card group block h-full rounded-2xl border border-white/10 bg-white/[0.02] p-5 transition hover:-translate-y-1 hover:border-brand-600/60"
            >
              <div className="flex items-baseline justify-between">
                <span className="font-display text-3xl font-semibold text-white/15 transition group-hover:text-brand-400">{String(i + 1).padStart(2, "0")}</span>
                <span className="font-mono text-[11px] text-mist/50">{s.minutes} 分</span>
              </div>
              <h2 className="mt-3 font-semibold text-mist">{s.title}</h2>
              <p className="mt-1 text-sm leading-relaxed text-mist/65">{s.lead}</p>
            </Link>
          </li>
        ))}
      </ol>
    </div>
  );
}
