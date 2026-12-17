import { useFetcher, useNavigation, useRevalidator, useSearchParams } from "moada-router";
import { FRAMEWORKS } from "../db";
import { Button, Card, DemoHeader, Input } from "../components/ui";
import type { Route } from "./+types/demos.search";

export const meta = () => [{ title: "検索 | MoadaRouter" }];

let loads = 0;

export async function loader({ request }: Route.LoaderArgs) {
  const q = new URL(request.url).searchParams.get("q") ?? "";
  const results = FRAMEWORKS.filter((f) => f.toLowerCase().includes(q.toLowerCase()));
  return { q, results, loads: ++loads };
}

export default function Search({ loaderData }: Route.ComponentProps) {
  const [params, setParams] = useSearchParams();
  const navigation = useNavigation();
  const revalidator = useRevalidator();
  const time = useFetcher<{ now: string }>();
  const searching = navigation.state === "loading" && navigation.location.pathname === "/demos/search";

  return (
    <div className="space-y-6">
      <DemoHeader title="検索" apis={["useSearchParams", "useRevalidator", "useFetcher().load", "リソースルート"]}>
        入力に合わせて URL の <code>?q=</code> を書き換え、loader で絞り込みます。履歴は積まない（<code>replace</code>）ので、戻るボタンで 1 文字ずつ戻ったりはしません。
      </DemoHeader>
      <Card>
        <div className="relative">
          <Input
            id="q"
            placeholder="フレームワーク名で検索"
            defaultValue={params.get("q") ?? ""}
            onChange={(e) => setParams(e.target.value ? { q: e.target.value } : {}, { replace: true })}
          />
          {searching ? <span className="absolute top-2.5 right-3 text-xs text-mist/55">検索中…</span> : null}
        </div>
        <ul id="results" className="mt-4 flex flex-wrap gap-2">
          {loaderData.results.map((r) => (
            <li key={r} className={`rounded-full px-3 py-1 text-sm ${r === "MoadaRouter" ? "bg-brand-600 text-white" : "bg-white/[0.06] text-mist/80"}`}>
              {r}
            </li>
          ))}
          {loaderData.results.length === 0 ? <li className="text-sm text-mist/70">「{loaderData.q}」に一致するものはありません</li> : null}
        </ul>
      </Card>
      <div className="grid gap-4 sm:grid-cols-2">
        <Card>
          <h2 className="text-sm font-semibold text-mist">loader の呼び直し</h2>
          <p className="mt-1 text-sm text-mist/70">
            この loader は <span id="loads" className="font-mono font-semibold text-mist">{loaderData.loads}</span> 回目の実行です（ワーカーごとに数えます）。
          </p>
          <Button variant="ghost" className="mt-3" id="revalidate" onClick={() => revalidator.revalidate()} disabled={revalidator.state !== "idle"}>
            {revalidator.state === "idle" ? "revalidate()" : "読み込み中…"}
          </Button>
        </Card>
        <Card>
          <h2 className="text-sm font-semibold text-mist">fetcher.load</h2>
          <p className="mt-1 text-sm text-mist/70">
            画面遷移せずにリソースルート <code>/api/time</code> を呼びます。
          </p>
          <div className="mt-3 flex items-center gap-3">
            <Button variant="ghost" id="load-time" onClick={() => time.load("/api/time")}>
              時刻を取得
            </Button>
            <span id="time" className="font-mono text-sm text-mist/80">
              {time.state === "loading" ? "…" : time.data?.now ?? "—"}
            </span>
          </div>
        </Card>
      </div>
    </div>
  );
}
