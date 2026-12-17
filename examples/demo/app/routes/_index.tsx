import { useRef, useState } from "react";
import { Link } from "moada-router";
import { animate, createDrawable, createMotionPath, createTimeline, scrambleText, stagger } from "animejs";
import { BENCH } from "../bench-data";
import { LogoMark } from "../components/logo";
import { CodeBlock } from "../components/code";
import { countUp, onView, trackGlow, useAnime } from "../lib/motion";

const one = BENCH[0];
const best = BENCH[BENCH.length - 1];

const FEATURES = [
  { icon: "⟲", title: "見慣れたルートモジュール", body: "loader / action / <Form> / useFetcher / ErrorBoundary / meta。ファイルを置けば、ファイル名がそのまま URL になります。" },
  { icon: "⚙", title: "Rust 製のサーバー", body: "ルーティングと HTTP は Rust。React の描画は CPU コアの数だけの V8 isolate で並列に行います。" },
  { icon: "≋", title: "ストリーミング SSR", body: "await しない Promise は HTML を先に返したあとで届きます。<Await> と <Suspense> でそのまま描けます。" },
  { icon: "◇", title: "Date も Map もそのまま", body: "loader の戻り値は Date・Map・Set・BigInt・入れ子の Promise まで、型ごとブラウザに届きます。" },
  { icon: "⇢", title: "必要な loader だけ", body: "画面遷移では変わったルートの loader だけを呼びます。呼ぶものがなければ通信しません。" },
  { icon: "▣", title: "1 つの実行ファイル", body: "本番サーバーに Node.js は要りません。moada start が build/ をそのまま配信します。" },
];

const CODE = `// app/routes/tasks.tsx
import { Form } from "moada-router";
import type { Route } from "./+types/tasks";

export async function loader() {
  return { tasks: await db.tasks.list(), at: new Date() };
}

export async function action({ request }: Route.ActionArgs) {
  const form = await request.formData();
  await db.tasks.add(String(form.get("title")));
  return { ok: true };
}

export default function Tasks({ loaderData }: Route.ComponentProps) {
  return (
    <Form method="post">
      {loaderData.tasks.map((t) => <Task key={t.id} task={t} />)}
      <input name="title" />
    </Form>
  );
}`;

/** 1 文字ずつ動かせるように span に分ける */
function Chars({ text, className = "" }: { text: string; className?: string }) {
  return (
    <span className={className} aria-label={text}>
      {[...text].map((c, i) => (
        <span key={i} data-char aria-hidden="true" className="inline-block whitespace-pre will-change-transform">
          {c}
        </span>
      ))}
    </span>
  );
}

export default function Home() {
  return (
    <main className="overflow-x-clip">
      <Hero />
      <Stats />
      <Flow />
      <Race />
      <Features />
      <SameCode />
      <Start />
    </main>
  );
}

// ---------------------------------------------------------------- ヒーロー

function Hero() {
  const ref = useAnime((root) => {
    const mark = root.querySelector<SVGElement>("[data-mark]")!;
    const tl = createTimeline({ defaults: { ease: "outExpo" } });
    tl.add(mark, { opacity: { from: 0, to: 1 }, duration: 10 })
      .add('[data-part="back"]', { scale: { from: 0.2 }, rotate: { from: -35 }, opacity: { from: 0 }, duration: 1100, ease: "outElastic(1, .55)" })
      .add('[data-part="front"]', { translateX: { from: 260 }, opacity: { from: 0 }, duration: 1000 }, "-=850")
      .add('[data-part="shine"]', { translateX: { from: 0, to: 1000 }, duration: 1200, ease: "inOutSine" }, "-=500")
      .add("[data-eyebrow]", { opacity: { from: 0, to: 1 }, innerHTML: scrambleText({ chars: "blocks", cursor: true }), duration: 900 }, 250)
      .add("h1 [data-char]", { opacity: { from: 0, to: 1 }, translateY: { from: 60 }, rotate: { from: 8 }, filter: { from: "blur(8px)", to: "blur(0px)" }, delay: stagger(28), duration: 1100 }, 380)
      .add("[data-hero-rest]", { opacity: { from: 0, to: 1 }, translateY: { from: 24 }, delay: stagger(110), duration: 900 }, "-=700");
    // 毎秒のページ数を数え上げる
    const n = root.querySelector<HTMLElement>("[data-speedup]");
    if (n) countUp(n, best.rps, { duration: 2000, delay: 900 });

    // 背景：漂う光と、流れる速度線
    animate("[data-orb]", {
      translateX: () => `${(Math.random() - 0.5) * 220}px`,
      translateY: () => `${(Math.random() - 0.5) * 140}px`,
      scale: () => 0.8 + Math.random() * 0.5,
      duration: () => 5000 + Math.random() * 3000,
      ease: "inOutSine",
      loop: true,
      alternate: true,
    });
    animate("[data-streak]", {
      translateX: { from: "-30vw", to: "130vw" },
      opacity: [{ to: 0.9, duration: 300 }, { to: 0, duration: 400, delay: () => 600 + Math.random() * 800 }],
      duration: () => 1400 + Math.random() * 1600,
      delay: () => Math.random() * 3000,
      loopDelay: 900,
      ease: "inQuad",
      loop: true,
    });
    // ゆっくり浮かぶロゴ
    animate(mark, { translateY: [{ to: -10 }, { to: 0 }], duration: 4200, ease: "inOutSine", loop: true, delay: 2200 });

    // マウスに合わせてロゴを傾ける
    const tilt = (e: MouseEvent) => {
      const x = e.clientX / window.innerWidth - 0.5;
      const y = e.clientY / window.innerHeight - 0.5;
      animate("[data-mark-tilt]", { rotateY: x * 22, rotateX: -y * 18, duration: 900, ease: "outQuad", composition: "replace" });
    };
    window.addEventListener("mousemove", tilt);
    return () => window.removeEventListener("mousemove", tilt);
  });

  return (
    <section ref={ref} className="relative isolate flex min-h-[calc(100svh-4rem)] items-center overflow-hidden">
      {/* 背景 */}
      <div className="grid-bg absolute inset-0 -z-10" />
      <div data-orb className="absolute top-[8%] left-[12%] -z-10 size-[34rem] rounded-full bg-brand-600/25 blur-[110px]" />
      <div data-orb className="absolute right-[6%] bottom-[2%] -z-10 size-[28rem] rounded-full bg-cyan-400/10 blur-[110px]" />
      <div className="pointer-events-none absolute inset-0 -z-10">
        {Array.from({ length: 16 }, (_, i) => (
          <span
            key={i}
            data-streak
            className="absolute left-0 h-px w-48 bg-gradient-to-r from-transparent via-brand-300/70 to-transparent opacity-0"
            style={{ top: `${6 + ((i * 37) % 88)}%` }}
          />
        ))}
      </div>

      <div className="mx-auto grid w-full max-w-6xl items-center gap-12 px-4 py-20 lg:grid-cols-[1.55fr_1fr]">
        <div>
          <p data-eyebrow className="font-mono text-xs tracking-[0.3em] text-brand-300 uppercase">
            Rust × React × V8
          </p>
          <h1 className="mt-6 font-display text-5xl leading-[1.05] font-semibold tracking-tight text-mist sm:text-6xl lg:text-[3.4rem] xl:text-[3.9rem]">
            <Chars text="書き慣れた React のまま、" className="block lg:whitespace-nowrap" />
            <span className="mt-2 block text-brand-300 [text-shadow:0_0_42px_rgb(106_169_172/0.55)]">
              <Chars text="毎秒 " />
              <span data-char className="inline-block tabular-nums" data-speedup>
                {best.rps.toLocaleString("en-US")}
              </span>
              <Chars text=" ページ。" />
            </span>
          </h1>
          <p data-anim="manual" data-hero-rest className="mt-8 max-w-xl text-lg leading-relaxed text-mist/75">
            MoadaRouter は、ルートモジュールを React のまま書ける Rust 製のフレームワークです。HTTP とルーティングを Rust に置き換え、SSR を CPU コアの数だけ並列に走らせます。
          </p>
          <div data-anim="manual" data-hero-rest className="mt-10 flex flex-wrap items-center gap-3">
            <Link
              to="/tutorial"
              prefetch="intent"
              className="group relative overflow-hidden rounded-lg bg-brand-600 px-5 py-3 text-sm font-semibold text-white shadow-[0_0_40px_-8px] shadow-brand-500 transition hover:bg-brand-500"
            >
              チュートリアルを始める <span className="inline-block transition group-hover:translate-x-1">→</span>
            </Link>
            <Link to="/demos" prefetch="intent" className="rounded-lg border border-white/15 px-5 py-3 text-sm font-semibold text-mist/85 transition hover:border-white/30 hover:bg-white/5">
              デモを触る
            </Link>
          </div>
          <div data-anim="manual" data-hero-rest>
            <CopyCommand />
          </div>
        </div>
        <div className="relative hidden lg:block [perspective:1200px]">
          <div data-mark-tilt className="[transform-style:preserve-3d]">
            <div data-mark className="opacity-0 drop-shadow-[0_40px_80px_rgb(79_130_135/0.45)]">
              <LogoMark className="w-full [&_[data-part]]:[transform-box:fill-box] [&_[data-part]]:origin-center" />
            </div>
          </div>
        </div>
      </div>
      <div className="absolute inset-x-0 bottom-6 flex justify-center">
        <span className="h-10 w-6 rounded-full border border-white/20 p-1">
          <span className="block h-2 w-full animate-bounce rounded-full bg-mist/60" />
        </span>
      </div>
    </section>
  );
}

function CopyCommand() {
  const [copied, setCopied] = useState(false);
  const cmd = "npx create-moada-router@latest";
  return (
    <button
      type="button"
      onClick={() =>
        navigator.clipboard?.writeText(cmd).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        })
      }
      className="mt-6 inline-flex max-w-full items-center gap-3 overflow-x-auto rounded-lg border border-white/10 bg-ink-900/80 px-4 py-2.5 font-mono text-xs whitespace-nowrap text-mist/70 sm:text-sm transition hover:border-brand-600 hover:text-mist"
    >
      <span className="text-brand-400">$</span> {cmd}
      <span className={`text-xs text-mist/50 ${copied ? "" : "hidden sm:inline"}`}>{copied ? "コピーしました" : "クリックでコピー"}</span>
    </button>
  );
}

// ---------------------------------------------------------------- 数字

function Stats() {
  const ref = useAnime((root) =>
    onView(root, () => {
      root.querySelectorAll<HTMLElement>("[data-count]").forEach((el, i) => {
        countUp(el, Number(el.dataset.count), { decimals: Number(el.dataset.decimals ?? 0), suffix: el.dataset.suffix ?? "", delay: i * 120 });
      });
      animate(root.querySelectorAll("[data-stat-line]"), { scaleX: { from: 0 }, duration: 1400, delay: stagger(120), ease: "outExpo" });
    }),
  );
  const items = [
    { n: best.rps, unit: "req/s", label: "SSR のスループット" },
    { n: best.p50, unit: "ms", label: "応答時間（中央値）", decimals: 2 },
    { n: best.p99, unit: "ms", label: "応答時間（p99）", decimals: 2 },
  ];
  return (
    <section ref={ref} className="mx-auto max-w-6xl px-4">
      <div data-anim="group" className="grid gap-px overflow-hidden rounded-2xl border border-white/10 bg-white/10 sm:grid-cols-3">
        {items.map((s) => (
          <div key={s.label} className="relative bg-ink-950 p-8">
            <p className="font-display text-5xl font-semibold tracking-tight text-mist tabular-nums">
              <span data-count={s.n} data-decimals={s.decimals ?? 0}>
                {s.n.toLocaleString("en-US")}
              </span>
              <span className="ml-1.5 text-2xl text-brand-300">{s.unit}</span>
            </p>
            <p className="mt-2 text-sm text-mist/65">{s.label}</p>
            <span data-stat-line className="absolute inset-x-8 bottom-0 h-px origin-left bg-gradient-to-r from-brand-400 to-transparent" />
          </div>
        ))}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- 仕組みの図

const LANES = [48, 114, 180, 246, 312];

function Flow() {
  const ref = useAnime((root) =>
    onView(root, () => {
      const tl = createTimeline({ defaults: { ease: "outExpo" } });
      tl.add(createDrawable(root.querySelectorAll(".wire")), { draw: { from: "0 0", to: "0 1" }, duration: 1400, delay: stagger(90), ease: "inOutQuad" })
        .add(root.querySelectorAll("[data-node]"), { opacity: { from: 0, to: 1 }, scale: { from: 0.6 }, delay: stagger(80), duration: 800, ease: "outBack" }, 200)
        .add(root.querySelectorAll("[data-flow-text]"), { opacity: { from: 0, to: 1 }, translateY: { from: 16 }, delay: stagger(90), duration: 800 }, 300);
      // 並列に流れるリクエスト
      root.querySelectorAll<SVGPathElement>("[data-lane]").forEach((path, lane) => {
        const dots = root.querySelectorAll(`[data-dot="${lane}"]`);
        animate(dots, {
          ...createMotionPath(path),
          opacity: [{ to: 1, duration: 120 }, { to: 1, duration: 1800 }, { to: 0, duration: 200 }],
          duration: 2100,
          delay: stagger(700, { start: 1200 + lane * 160 }),
          loop: true,
          ease: "inOutSine",
        });
      });
      animate(root.querySelectorAll("[data-pulse]"), {
        opacity: [{ to: 1 }, { to: 0.35 }],
        duration: 700,
        delay: stagger(140),
        loop: true,
        alternate: true,
        ease: "inOutSine",
      });
    }),
  );

  return (
    <section ref={ref} id="how" className="mx-auto mt-40 max-w-6xl scroll-mt-24 px-4">
      <div className="max-w-2xl">
        <p data-flow-text data-anim="manual" className="font-mono text-xs tracking-[0.3em] text-brand-300 uppercase">
          How it works
        </p>
        <h2 data-flow-text data-anim="manual" className="mt-4 font-display text-4xl font-semibold tracking-tight text-mist sm:text-5xl">
          リクエストを、コアの数だけ並列に。
        </h2>
        <p data-flow-text data-anim="manual" className="mt-4 text-mist/72">
          Node は 1 つのスレッドで描画を順番に待ちます。MoadaRouter は Rust が受けたリクエストを V8 isolate のプールに配り、React の描画を同時に進めます。
        </p>
      </div>
      <div className="mt-12 overflow-x-auto rounded-2xl border border-white/10 bg-ink-900/50 p-4">
        <svg viewBox="0 0 920 360" className="min-w-[720px]">
          <defs>
            <linearGradient id="wire-g" x1="0" x2="1">
              <stop offset="0" stopColor="#6aa9ac" stopOpacity="0.15" />
              <stop offset="0.5" stopColor="#6aa9ac" stopOpacity="0.7" />
              <stop offset="1" stopColor="#6aa9ac" stopOpacity="0.15" />
            </linearGradient>
            <radialGradient id="dot-g">
              <stop offset="0" stopColor="#e9fffe" />
              <stop offset="1" stopColor="#6aa9ac" stopOpacity="0" />
            </radialGradient>
          </defs>
          {LANES.map((y, i) => (
            <path key={i} data-lane className="wire" d={`M70 180 L430 180 C530 180 520 ${y} 620 ${y} L790 ${y} C840 ${y} 830 180 880 180`} fill="none" stroke="url(#wire-g)" strokeWidth="1.5" />
          ))}
          {LANES.map((_, lane) =>
            [0, 1, 2].map((k) => <circle key={`${lane}-${k}`} data-dot={lane} r="7" fill="url(#dot-g)" opacity="0" />),
          )}
          <g data-node>
            <circle cx="70" cy="180" r="30" fill="#0c1116" stroke="#6aa9ac" strokeOpacity="0.5" />
            <text x="70" y="185" textAnchor="middle" className="fill-mist/80 text-[13px]">HTTP</text>
          </g>
          <g data-node>
            <rect x="250" y="138" width="180" height="84" rx="16" fill="#12262a" stroke="#4f8287" />
            <text x="340" y="174" textAnchor="middle" className="fill-mist font-display text-[20px] font-semibold">Rust</text>
            <text x="340" y="198" textAnchor="middle" className="fill-mist/65 font-mono text-[11px]">axum · ルーティング</text>
          </g>
          {LANES.map((y, i) => (
            <g key={i} data-node>
              <rect x="620" y={y - 22} width="170" height="44" rx="10" fill="#0c1116" stroke="#4f8287" strokeOpacity="0.7" />
              <circle data-pulse cx="640" cy={y} r="4" fill="#8cc3c4" opacity="0.35" />
              <text x="656" y={y + 4} className="fill-mist/80 font-mono text-[12px]">
                V8 isolate {i + 1}
              </text>
            </g>
          ))}
          <g data-node>
            <circle cx="880" cy="180" r="26" fill="#0c1116" stroke="#6aa9ac" strokeOpacity="0.5" />
            <text x="880" y="184" textAnchor="middle" className="fill-mist/80 text-[11px]">HTML</text>
          </g>
        </svg>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- 競争

function Race() {
  const ref = useAnime((root) =>
    onView(root, () => {
      root.querySelectorAll<HTMLElement>("[data-bar]").forEach((bar, i) => {
        animate(bar, { width: { from: "0%", to: bar.dataset.bar + "%" }, duration: i === 0 ? 2600 : 1500, delay: 200, ease: i === 0 ? "outSine" : "outExpo" });
      });
      root.querySelectorAll<HTMLElement>("[data-race-n]").forEach((el, i) => countUp(el, Number(el.dataset.raceN), { duration: i === 0 ? 2600 : 1500, delay: 200 }));
    }),
  );
  const max = best.rps;
  return (
    <section ref={ref} className="mx-auto mt-40 max-w-6xl px-4">
      <div className="grid items-end gap-10 lg:grid-cols-[1fr_1.4fr]">
        <div data-anim>
          <p className="font-mono text-xs tracking-[0.3em] text-brand-300 uppercase">Scaling</p>
          <h2 className="mt-4 font-display text-4xl font-semibold tracking-tight text-mist sm:text-5xl">コアを足すほど、速くなる。</h2>
          <p className="mt-4 text-mist/72">ワーカー（V8 isolate）を増やすと、1 秒あたりに返せるページの数がそのまま伸びます。loader を 2 つ持つページを、ストリーミング SSR で返したときの数字です。</p>
          <Link to="/benchmark" prefetch="intent" className="mt-6 inline-block text-sm text-brand-300 hover:text-brand-700">
            ベンチマークを詳しく見る →
          </Link>
        </div>
        <div data-anim className="space-y-6 rounded-2xl border border-white/10 bg-ink-900/50 p-8">
          {[one, best].map((b, i) => (
            <div key={b.name}>
              <div className="flex items-baseline justify-between text-sm">
                <span className={i ? "text-mist" : "text-mist/65"}>{b.name}</span>
                <span className="font-mono text-mist/80 tabular-nums">
                  <span data-race-n={b.rps}>{b.rps.toLocaleString("en-US")}</span> req/s
                </span>
              </div>
              <div className="mt-2 h-4 overflow-hidden rounded-full bg-white/5">
                <div
                  data-bar={Math.max(1.2, (b.rps / max) * 100)}
                  className={`h-full rounded-full ${i ? "bg-gradient-to-r from-brand-600 via-brand-400 to-brand-300 shadow-[0_0_24px] shadow-brand-400/60" : "bg-white/25"}`}
                  style={{ width: `${Math.max(1.2, (b.rps / max) * 100)}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- 機能

function Features() {
  return (
    <section className="mx-auto mt-40 max-w-6xl px-4">
      <h2 data-anim className="font-display text-4xl font-semibold tracking-tight text-mist sm:text-5xl">
        速さのために、何も手放さない。
      </h2>
      <div data-anim="group" className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {FEATURES.map((f) => (
          <div key={f.title} onMouseMove={trackGlow} className="glow-card rounded-2xl border border-white/10 bg-white/[0.02] p-6 transition hover:border-brand-600/60">
            <span className="grid size-10 place-items-center rounded-lg bg-brand-50 text-lg text-brand-300">{f.icon}</span>
            <h3 className="mt-4 font-semibold text-mist">{f.title}</h3>
            <p className="mt-2 text-sm leading-relaxed text-mist/70">{f.body}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- コード

function SameCode() {
  const ref = useAnime((root) =>
    onView(root, () => {
      animate(root.querySelectorAll("[data-line]"), { opacity: { from: 0, to: 1 }, translateX: { from: -14 }, delay: stagger(35), duration: 600, ease: "outQuad" });
    }),
  );
  return (
    <section className="mx-auto mt-40 grid max-w-6xl items-center gap-12 px-4 lg:grid-cols-[1fr_1.3fr]">
      <div data-anim>
        <p className="font-mono text-xs tracking-[0.3em] text-brand-300 uppercase">Same API</p>
        <h2 className="mt-4 font-display text-4xl font-semibold tracking-tight text-mist sm:text-5xl">いつもの書き方を、そのまま。</h2>
        <p className="mt-4 leading-relaxed text-mist/72">
          loader でデータを読み、action で書き込み、画面は React のコンポーネントで描く。loader の戻り値に付く型は、<code className="rounded bg-white/5 px-1.5 text-brand-300">+types</code> から自動で生成します。
        </p>
      </div>
      <div ref={ref}>
        <CodeBlock code={CODE} file="app/routes/tasks.tsx" />
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- はじめる（CLI の再生）

const BIG = ["█▄ ▄█ ▄▀▀▀▄ ▄▀▀▀▄ █▀▀▀▄ ▄▀▀▀▄", "█ ▀ █ █   █ █▀▀▀█ █   █ █▀▀▀█", "▀   ▀  ▀▀▀  ▀   ▀ ▀▀▀▀  ▀   ▀"];

function Start() {
  const [run, setRun] = useState(0);
  const typed = useRef<HTMLSpanElement>(null);
  const ref = useAnime(
    (root) => {
      const play = () => {
        const cmd = "npx create-moada-router my-app";
        const state = { n: 0 };
        const lines = root.querySelectorAll("[data-term-line]");
        animate(lines, { opacity: 0, duration: 0 });
        const tl = createTimeline({ defaults: { ease: "outQuad" } });
        tl.add(state, {
          n: cmd.length,
          duration: cmd.length * 45,
          ease: "linear",
          modifier: Math.round,
          onUpdate: () => {
            if (typed.current) typed.current.textContent = cmd.slice(0, state.n);
          },
        });
        lines.forEach((l, i) => {
          tl.add(l, { opacity: { from: 0, to: 1 }, translateY: { from: 6, to: 0 }, duration: 260 }, i === 0 ? "+=250" : i < 4 ? "+=40" : "+=320");
        });
      };
      if (run === 0) return onView(root, play);
      play();
    },
    [run],
  );
  return (
    <section className="mx-auto mt-40 grid max-w-6xl items-center gap-12 px-4 lg:grid-cols-2">
      <div data-anim>
        <p className="font-mono text-xs tracking-[0.3em] text-brand-300 uppercase">Get started</p>
        <h2 className="mt-4 font-display text-4xl font-semibold tracking-tight text-mist sm:text-5xl">コマンド 1 つで、5 分後には動いている。</h2>
        <p className="mt-4 leading-relaxed text-mist/72">プロジェクトの作成から、ページの追加、データの読み書き、本番での起動まで、チュートリアルで順に試せます。</p>
        <div className="mt-8 flex gap-3">
          <Link to="/tutorial" prefetch="intent" className="rounded-lg bg-brand-600 px-5 py-3 text-sm font-semibold text-white transition hover:bg-brand-500">
            チュートリアルを始める →
          </Link>
          <button type="button" onClick={() => setRun((r) => r + 1)} className="rounded-lg border border-white/15 px-4 py-3 text-sm text-mist/70 transition hover:bg-white/5">
            もう一度再生
          </button>
        </div>
      </div>
      <div ref={ref} className="overflow-hidden rounded-xl border border-white/10 bg-[#05080a] font-mono text-[12.5px] leading-relaxed shadow-2xl shadow-black/50">
        <div className="flex items-center gap-2 border-b border-white/5 px-4 py-2.5">
          <span className="size-2.5 rounded-full bg-rose-400/70" />
          <span className="size-2.5 rounded-full bg-amber-300/70" />
          <span className="size-2.5 rounded-full bg-emerald-400/70" />
          <span className="ml-2 text-xs text-mist/50">zsh</span>
        </div>
        <div className="min-h-[19rem] p-5 text-mist/80">
          <p>
            <span className="text-brand-400">~ $</span> <span ref={typed}>npx create-moada-router my-app</span>
            <span className="ml-0.5 inline-block h-4 w-2 translate-y-0.5 animate-pulse bg-mist/70" />
          </p>
          <div className="mt-3 leading-[1.15]">
            {BIG.map((l, i) => (
              <p data-term-line key={i} className="bg-gradient-to-r from-cyan-300 via-violet-400 to-orange-400 bg-clip-text whitespace-pre text-transparent">
                {l}
              </p>
            ))}
          </div>
          <p data-term-line className="mt-3 text-mist/55">
            v0.1.0 · React × Rust
          </p>
          <p data-term-line className="mt-3">
            <span className="text-emerald-400">◇</span> プロジェクトのフォルダ名は？ <span className="text-mist/65">my-app</span>
          </p>
          <p data-term-line>
            <span className="text-emerald-400">◇</span> テンプレート <span className="text-mist/65">Tailwind CSS</span>
          </p>
          <p data-term-line>
            <span className="text-emerald-400">✔</span> 依存パッケージを入れました <span className="text-mist/50">(npm) 4.2s</span>
          </p>
          <p data-term-line className="mt-3 text-brand-300">✨ my-app の準備ができました！</p>
          <p data-term-line className="mt-3">
            <span className="text-brand-400">~ $</span> cd my-app && npm run dev
          </p>
          <p data-term-line className="text-mist/72">MoadaRouter: http://localhost:3000 (JS ワーカー 5 個)</p>
        </div>
      </div>
    </section>
  );
}
