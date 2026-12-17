import { useEffect } from "react";
import { Link, Links, Meta, NavLink, Outlet, Scripts, ScrollRestoration, isRouteErrorResponse, useLocation, useNavigation } from "moada-router";
import { Logo } from "./components/logo";
import { revealAll } from "./lib/motion";
import type { Route } from "./+types/root";

export const meta: Route.MetaFunction = () => [
  { title: "MoadaRouter — React のまま、Rust の速さで" },
  { name: "description", content: "ルートモジュールを React のまま書けて、Rust と V8 の並列 SSR で毎秒 5 万ページを返す React フレームワーク" },
  { name: "theme-color", content: "#070a0d" },
];

export const links: Route.LinksFunction = () => [
  { rel: "icon", href: "/favicon.svg", type: "image/svg+xml" },
  { rel: "preconnect", href: "https://fonts.googleapis.com" },
  { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
  { rel: "stylesheet", href: "https://fonts.googleapis.com/css2?family=Oswald:wght@500;600;700&family=JetBrains+Mono:wght@400;500&family=Inter:wght@400;500;600&display=swap" },
];

export const NAV = [
  { to: "/", label: "ホーム", end: true },
  { to: "/tutorial", label: "チュートリアル" },
  { to: "/demos", label: "デモ" },
  { to: "/benchmark", label: "ベンチマーク" },
];

export function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ja" suppressHydrationWarning>
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        {/* JS が動くときだけ、アニメーションする要素を最初は隠す（app.css の .js [data-anim]） */}
        <script dangerouslySetInnerHTML={{ __html: "document.documentElement.classList.add('js')" }} />
        <Meta />
        <Links />
      </head>
      <body className="min-h-screen bg-ink-950 font-sans text-mist/90 antialiased">
        {children}
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}

function ProgressBar() {
  const navigation = useNavigation();
  if (navigation.state === "idle") return null;
  return (
    <div className="fixed inset-x-0 top-0 z-50 h-0.5 overflow-hidden bg-brand-100" id="progress">
      <div className="h-full w-1/3 bg-brand-400 [animation:moada-progress_1s_ease-in-out_infinite]" />
    </div>
  );
}

function Header() {
  return (
    <header className="sticky top-0 z-40 border-b border-white/[0.06] bg-ink-950/70 backdrop-blur-xl">
      <div className="mx-auto flex h-16 max-w-6xl items-center gap-6 px-4">
        <Link to="/" className="flex items-center" aria-label="MoadaRouter ホーム">
          <Logo className="text-[22px]" />
        </Link>
        <nav className="-mr-2 ml-auto flex gap-0.5 overflow-x-auto text-sm whitespace-nowrap sm:gap-1">
          {NAV.map((n) => (
            <NavLink
              key={n.to}
              to={n.to}
              end={n.end}
              prefetch="intent"
              className={({ isActive, isPending }) =>
                `rounded-md px-2 py-1.5 transition sm:px-3 ${isActive ? "bg-white/[0.07] text-mist" : "text-mist/70 hover:text-mist"} ${isPending ? "animate-pulse" : ""}`
              }
            >
              {n.label}
            </NavLink>
          ))}
        </nav>
      </div>
    </header>
  );
}

const FOOTER = [
  { title: "はじめる", links: [["/tutorial", "チュートリアル"], ["/tutorial/setup", "プロジェクトを作る"], ["/tutorial/deploy", "本番で動かす"]] },
  { title: "デモ", links: [["/demos/tasks", "タスク管理"], ["/demos/stream", "ストリーミング"], ["/demos/errors", "エラー処理"]] },
  { title: "性能", links: [["/benchmark", "ベンチマーク"], ["/#how", "仕組み"]] },
] as const;

function Footer() {
  return (
    <footer className="relative mt-40 border-t border-white/[0.07] bg-ink-900/40">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-brand-400/50 to-transparent" />
      <div className="mx-auto grid max-w-6xl gap-10 px-4 py-14 sm:grid-cols-2 lg:grid-cols-[1.6fr_1fr_1fr_1fr]">
        <div>
          <Logo className="text-xl" />
          <p className="mt-4 max-w-xs text-sm leading-relaxed text-mist/65">React Router v7 と同じ書き方で、サーバーとルーティングを Rust に。</p>
          <code className="mt-5 inline-block rounded-lg border border-white/10 bg-ink-950 px-3 py-2 font-mono text-xs text-mist/75">
            <span className="text-brand-400">$</span> npx create-moada-router@latest
          </code>
        </div>
        {FOOTER.map((col) => (
          <div key={col.title}>
            <p className="font-mono text-[11px] tracking-[0.2em] text-mist/50 uppercase">{col.title}</p>
            <ul className="mt-4 space-y-2.5 text-sm">
              {col.links.map(([to, label]) => (
                <li key={to}>
                  <Link to={to} prefetch="intent" className="text-mist/75 transition hover:text-mist">
                    {label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="border-t border-white/[0.05]">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-5 text-xs text-mist/50">
          <span>MIT License</span>
          <span className="font-mono">Rust · React 19 · V8</span>
        </div>
      </div>
    </footer>
  );
}

export default function Root() {
  const { pathname } = useLocation();
  // ページを移るたびに、新しく出てきた data-anim の要素をスクロールに合わせて出す
  useEffect(() => revealAll(), [pathname]);
  return (
    <>
      <ProgressBar />
      <Header />
      <Outlet />
      <Footer />
    </>
  );
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  const notFound = isRouteErrorResponse(error) && error.status === 404;
  return (
    <>
      <Header />
      <main className="mx-auto max-w-xl px-4 py-32 text-center">
        <p className="font-display text-8xl font-bold text-brand-500">{isRouteErrorResponse(error) ? error.status : "500"}</p>
        <h1 className="mt-4 text-2xl font-semibold text-mist">{notFound ? "ページが見つかりません" : "エラーが発生しました"}</h1>
        <p className="mt-2 text-mist/65">
          {isRouteErrorResponse(error) ? String(error.data) : error instanceof Error ? error.message : String(error)}
        </p>
        <Link to="/" className="mt-8 inline-block rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-500">
          ホームへ戻る
        </Link>
      </main>
    </>
  );
}
