import { NavLink, Outlet, useLocation } from "moada-router";
import { Inspector } from "../components/inspector";
import { SourcePanel } from "../components/source";

export const DEMOS = [
  {
    id: "tasks",
    to: "/demos/tasks",
    title: "タスク管理",
    desc: "Form・action・fetcher・楽観的更新",
    learn: "フォームで書き込み、返事を待たずに画面を先に変える",
    icon: "✓",
    tone: "from-emerald-400/25",
  },
  {
    id: "stream",
    to: "/demos/stream",
    title: "ストリーミング",
    desc: "遅延データと <Await>",
    learn: "遅いデータを待たずにページを出し、届いた順に埋める",
    icon: "≋",
    tone: "from-sky-400/25",
  },
  {
    id: "search",
    to: "/demos/search",
    title: "検索",
    desc: "useSearchParams・fetcher.load・revalidate",
    learn: "URL の検索条件と loader をつなぎ、ページを移らずにデータを取る",
    icon: "⌕",
    tone: "from-violet-400/25",
  },
  {
    id: "client",
    to: "/demos/client",
    title: "clientLoader",
    desc: "ブラウザで動く loader / action",
    learn: "localStorage や画面の大きさを、loader と同じ形で扱う",
    icon: "◐",
    tone: "from-amber-300/25",
  },
  {
    id: "upload",
    to: "/demos/upload",
    title: "アップロード",
    desc: "multipart/form-data・useBlocker",
    learn: "ファイルを受け取り、書きかけのまま離れようとしたら止める",
    icon: "⇪",
    tone: "from-rose-400/25",
  },
  {
    id: "errors",
    to: "/demos/errors",
    title: "エラー処理",
    desc: "ErrorBoundary・404・本番でのエラー",
    learn: "失敗をルートごとに受け止め、ほかの部分は動かし続ける",
    icon: "!",
    tone: "from-orange-400/25",
  },
];

export default function Demos() {
  const { pathname } = useLocation();
  const current = DEMOS.find((d) => d.to === pathname);
  return (
    <div className="mx-auto grid max-w-6xl grid-cols-1 gap-10 px-4 py-12 md:grid-cols-[15rem_1fr]">
      <aside className="min-w-0 md:sticky md:top-24 md:self-start">
        <NavLink to="/demos" end className="px-3 font-mono text-[11px] tracking-[0.25em] text-brand-300 uppercase hover:text-brand-700">
          Demos
        </NavLink>
        <nav className="-mx-4 mt-3 flex gap-1 overflow-x-auto px-4 pb-1 md:mx-0 md:flex-col md:overflow-visible md:px-0 md:pb-0">
          {DEMOS.map((d) => (
            <NavLink
              key={d.to}
              to={d.to}
              prefetch="intent"
              className={({ isActive }) =>
                `group flex shrink-0 items-center gap-3 rounded-xl px-3 py-2.5 transition ${isActive ? "bg-white/[0.06] ring-1 ring-white/12" : "hover:bg-white/[0.04]"}`
              }
            >
              {({ isActive }) => (
                <>
                  <span
                    className={`grid size-8 shrink-0 place-items-center rounded-lg bg-gradient-to-br ${d.tone} to-transparent text-sm ring-1 ring-white/10 ${isActive ? "text-mist" : "text-mist/70"}`}
                  >
                    {d.icon}
                  </span>
                  <span className="min-w-0">
                    <span className={`block text-sm font-medium ${isActive ? "text-mist" : "text-mist/85"}`}>{d.title}</span>
                    <span className="hidden truncate text-xs text-mist/55 md:block">{d.desc}</span>
                  </span>
                </>
              )}
            </NavLink>
          ))}
        </nav>
        <p className="mt-6 hidden rounded-xl border border-white/8 bg-white/[0.02] p-3 text-xs leading-relaxed text-mist/60 md:block">
          右下の <span className="font-mono text-brand-300">Network</span> に、サーバーで動いた loader と action が出ます。遷移しても通信しない場面にも注目してください。
        </p>
      </aside>
      <section className="min-w-0">
        <Outlet />
        {current ? <SourcePanel key={current.id} id={current.id} /> : null}
      </section>
      <Inspector />
    </div>
  );
}
