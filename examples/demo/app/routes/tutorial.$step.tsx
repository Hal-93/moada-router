import { useEffect } from "react";
import { Link, useNavigate } from "moada-router";
import { animate, stagger } from "animejs";
import { STEPS, findStep } from "../tutorial";
import { CodeBlock } from "../components/code";
import { Rich } from "../components/rich";
import { useAnime } from "../lib/motion";
import type { Route } from "./+types/tutorial.$step";

export async function loader({ params }: Route.LoaderArgs) {
  const index = findStep(params.step);
  if (index < 0) throw new Response(`「${params.step}」というステップはありません`, { status: 404 });
  const pick = (i: number) => (STEPS[i] ? { slug: STEPS[i].slug, title: STEPS[i].title } : null);
  return { index, total: STEPS.length, step: STEPS[index], prev: pick(index - 1), next: pick(index + 1) };
}

export const meta: Route.MetaFunction = ({ loaderData }) => [{ title: `${loaderData?.step.title ?? "チュートリアル"} | MoadaRouter` }];

export default function TutorialStep({ loaderData }: Route.ComponentProps) {
  const { index, total, step, prev, next } = loaderData;
  const navigate = useNavigate();

  // ステップが変わるたびに、見出しと中身を順に出す
  const ref = useAnime(
    (root) => {
      animate(root.querySelectorAll("[data-step-head] > *"), {
        opacity: { from: 0, to: 1 },
        translateY: { from: 22 },
        filter: { from: "blur(6px)", to: "blur(0px)" },
        delay: stagger(70),
        duration: 800,
        ease: "outExpo",
      });
      animate(root.querySelectorAll("[data-block]"), {
        opacity: { from: 0, to: 1 },
        translateY: { from: 26 },
        delay: stagger(80, { start: 180 }),
        duration: 800,
        ease: "outExpo",
      });
      animate(root.querySelectorAll("[data-step-num]"), { innerHTML: { from: 0, to: index + 1 }, modifier: (v: number) => String(Math.round(v)).padStart(2, "0"), duration: 700, ease: "outExpo" });
    },
    [step.slug],
  );

  // ← → キーで前後のステップへ
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLElement && /INPUT|TEXTAREA/.test(e.target.tagName)) return;
      if (e.key === "ArrowRight" && next) navigate(`/tutorial/${next.slug}`);
      if (e.key === "ArrowLeft" && prev) navigate(`/tutorial/${prev.slug}`);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [prev, next, navigate]);

  return (
    <article ref={ref} className="max-w-3xl">
      <header data-step-head>
        <p className="flex items-center gap-3 font-mono text-xs tracking-[0.25em] text-brand-300 uppercase">
          <span>
            Step <span data-step-num>{String(index + 1).padStart(2, "0")}</span> / {String(total).padStart(2, "0")}
          </span>
          <span className="h-px w-10 bg-brand-600" />
          <span className="tracking-normal text-mist/55 normal-case">約 {step.minutes} 分</span>
        </p>
        <h1 className="mt-4 font-display text-4xl font-semibold tracking-tight text-mist sm:text-5xl">{step.title}</h1>
        <p className="mt-3 text-lg text-mist/72">{step.lead}</p>
      </header>

      <div className="mt-10 space-y-6">
        {step.blocks.map((b, i) => (
          <div key={`${step.slug}-${i}`} data-block>
            {b.type === "p" ? (
              <p className="leading-[1.9] text-mist/80">
                <Rich text={b.text} />
              </p>
            ) : b.type === "code" ? (
              <CodeBlock code={b.code} file={b.file} lang={b.lang} />
            ) : b.type === "note" ? (
              <div className="rounded-xl border border-brand-600/40 bg-brand-50/60 p-4 text-sm leading-relaxed text-mist/75">
                <span className="mr-2 font-semibold text-brand-300">ポイント</span>
                <Rich text={b.text} />
              </div>
            ) : (
              <Link
                to={b.to}
                prefetch="intent"
                className="group flex items-center gap-4 rounded-xl border border-white/10 bg-gradient-to-r from-brand-600/20 to-transparent p-4 transition hover:border-brand-400/60"
              >
                <span className="grid size-9 shrink-0 place-items-center rounded-full bg-brand-600 text-white transition group-hover:scale-110">▶</span>
                <span className="text-sm text-mist/85">
                  <span className="block text-xs text-brand-300">このサイトで試す</span>
                  {b.label}
                </span>
                <span className="ml-auto text-mist/55 transition group-hover:translate-x-1 group-hover:text-mist">→</span>
              </Link>
            )}
          </div>
        ))}
      </div>

      <nav className="mt-16 grid gap-3 border-t border-white/10 pt-8 sm:grid-cols-2">
        {prev ? (
          <Link to={`/tutorial/${prev.slug}`} prefetch="intent" className="rounded-xl border border-white/10 p-4 transition hover:border-white/25">
            <span className="text-xs text-mist/55">← 前へ</span>
            <span className="mt-1 block text-mist/85">{prev.title}</span>
          </Link>
        ) : (
          <span />
        )}
        {next ? (
          <Link to={`/tutorial/${next.slug}`} prefetch="intent" className="rounded-xl border border-brand-600/50 bg-brand-600/10 p-4 text-right transition hover:border-brand-400 hover:bg-brand-600/20">
            <span className="text-xs text-brand-300">次へ →</span>
            <span className="mt-1 block text-mist">{next.title}</span>
          </Link>
        ) : (
          <Link to="/demos" prefetch="intent" className="rounded-xl border border-brand-600/50 bg-brand-600/10 p-4 text-right transition hover:border-brand-400">
            <span className="text-xs text-brand-300">完了 🎉</span>
            <span className="mt-1 block text-mist">デモをすべて触ってみる</span>
          </Link>
        )}
      </nav>
      <p className="mt-4 text-center text-xs text-mist/45">← → キーでも移動できます</p>
    </article>
  );
}
