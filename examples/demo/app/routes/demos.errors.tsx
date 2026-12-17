import { Link, data, isRouteErrorResponse, useNavigation } from "moada-router";
import { Card, DemoHeader } from "../components/ui";
import type { Route } from "./+types/demos.errors";

// サーバー（Workers は UTC）とブラウザで同じ文字になるよう、時間帯を固定する
const JST = { timeZone: "Asia/Tokyo" } as const;

export const meta = () => [{ title: "エラー処理 | MoadaRouter" }];

export async function loader({ request }: Route.LoaderArgs) {
  const kind = new URL(request.url).searchParams.get("fail");
  await new Promise((r) => setTimeout(r, 250));
  if (kind === "404") throw data({ message: "その商品はありません（id: 999）" }, 404);
  if (kind === "403") throw data({ message: "このページを見る権限がありません" }, 403);
  if (kind === "crash") throw new Error("データベースに接続できません（わざと失敗させています）");
  return { checkedAt: new Date() };
}

const CASES = [
  { fail: "404", label: "404 を投げる", note: "throw data(..., 404)", tone: "text-amber-200" },
  { fail: "403", label: "403 を投げる", note: "throw data(..., 403)", tone: "text-amber-200" },
  { fail: "crash", label: "想定外のエラー", note: "throw new Error()", tone: "text-rose-300" },
];

function Intro() {
  return (
    <DemoHeader title="エラー処理" apis={["ErrorBoundary", "throw data()", "isRouteErrorResponse", "useRouteError"]}>
      loader で起きた失敗は、いちばん近い <code>ErrorBoundary</code> が受け止めます。このページの枠（左のメニューや右下の Network）は、エラーの間も動き続けます。本番では想定外のエラーの中身を隠し、<code>Unexpected Server Error</code> だけをブラウザに送ります。
    </DemoHeader>
  );
}

function Cases({ active }: { active?: string }) {
  const navigation = useNavigation();
  const pending = navigation.state === "loading" ? new URLSearchParams(navigation.location.search).get("fail") : null;
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      {CASES.map((c) => (
        <Link
          key={c.fail}
          to={`?fail=${c.fail}`}
          className={`rounded-xl border px-4 py-3 transition ${active === c.fail ? "border-white/25 bg-white/[0.06]" : "border-white/10 bg-white/[0.02] hover:border-white/20"}`}
        >
          <span className={`block text-sm font-medium ${c.tone}`}>{pending === c.fail ? "読み込み中…" : c.label}</span>
          <span className="mt-0.5 block font-mono text-[11px] text-mist/55">{c.note}</span>
        </Link>
      ))}
    </div>
  );
}

export default function Errors({ loaderData }: Route.ComponentProps) {
  return (
    <div className="space-y-6">
      <Intro />
      <Cases />
      <Card>
        <p id="errors-ok" className="flex items-center gap-2 text-sm text-emerald-300">
          <span className="size-2 rounded-full bg-emerald-400" />
          いまは正常です（{loaderData.checkedAt.toLocaleTimeString("ja-JP", JST)} に確認）
        </p>
        <p className="mt-2 text-sm text-mist/65">上のボタンを押すと、loader がそれぞれの失敗を投げます。</p>
      </Card>
    </div>
  );
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  const isResponse = isRouteErrorResponse(error);
  const status = isResponse ? error.status : 500;
  const message = isResponse
    ? String((error.data as { message?: string })?.message ?? error.data)
    : error instanceof Error
      ? error.message
      : "不明なエラー";
  const active = isResponse ? String(error.status) : "crash";
  return (
    <div className="space-y-6">
      <Intro />
      <Cases active={active} />
      <div id="errors-boundary" className="relative overflow-hidden rounded-2xl border border-rose-400/25 bg-rose-500/[0.06] p-6">
        <div className="absolute -top-10 -right-6 font-display text-[9rem] leading-none font-bold text-rose-400/10 select-none">{status}</div>
        <p className="font-mono text-[11px] tracking-[0.25em] text-rose-300 uppercase">ErrorBoundary が受け止めました</p>
        <p className="mt-3 text-xl font-semibold text-mist">{message}</p>
        <p className="mt-2 text-sm text-mist/65">
          {isResponse ? `isRouteErrorResponse(error) が true（status ${status}）。` : "Error のインスタンス。本番ではこの文は隠され、Unexpected Server Error になります。"}
        </p>
        <Link to="/demos/errors" className="mt-5 inline-block rounded-lg bg-white/10 px-4 py-2 text-sm font-medium text-mist transition hover:bg-white/15">
          正常な状態に戻す
        </Link>
      </div>
    </div>
  );
}
