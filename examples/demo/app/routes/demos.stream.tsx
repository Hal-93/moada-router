import { Suspense } from "react";
import { Await, useAsyncError } from "moada-router";
import { Card, DemoHeader, Skeleton } from "../components/ui";
import type { Route } from "./+types/demos.stream";

// サーバー（Workers は UTC）とブラウザで同じ文字になるよう、時間帯を固定する
const JST = { timeZone: "Asia/Tokyo" } as const;

export const meta = () => [{ title: "ストリーミング | MoadaRouter" }];

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function loader({ request }: Route.LoaderArgs) {
  // fetch はサーバー側（Rust の reqwest）で実行される
  const res = await fetch(new URL("/api/time", request.url));
  const { now } = (await res.json()) as { now: string };
  // await しない Promise は、HTML を先に返したあとで届く
  const stats = sleep(700).then(() => ({ visitors: 1284, conversion: 3.2, at: new Date() }));
  const recommendations = sleep(1500).then(() => ["ストリーミング SSR", "Rust の V8 isolate プール", "楽観的更新"]);
  const flaky = sleep(1100).then(() => {
    throw new Error("外部 API がタイムアウトしました（わざと失敗させています）");
  });
  return { now, stats, recommendations, flaky };
}

export default function Stream({ loaderData }: Route.ComponentProps) {
  return (
    <div className="space-y-6">
      <DemoHeader title="ストリーミング" apis={["loader の Promise", "<Await>", "<Suspense>", "useAsyncError", "fetch"]}>
        ページの枠はすぐに表示し、遅いデータは届いたものから順に差し込みます。再読み込みすると、0.7 秒・1.1 秒・1.5 秒の順に埋まっていくのが見えます。
      </DemoHeader>
      <p className="text-sm text-mist/70">
        サーバーで fetch した時刻: <span id="now" className="font-mono">{loaderData.now}</span>
      </p>
      <div className="grid gap-4 sm:grid-cols-2">
        <Card>
          <h2 className="text-sm font-semibold text-mist/70">今日の訪問者（0.7 秒）</h2>
          <Suspense fallback={<Skeleton className="mt-3 h-10 w-32" />}>
            <Await resolve={loaderData.stats}>
              {(s) => (
                <div id="stats" className="mt-2">
                  <p className="text-3xl font-bold text-mist">{s.visitors.toLocaleString()}</p>
                  <p className="text-xs text-mist/70">
                    コンバージョン {s.conversion}%・{s.at instanceof Date ? s.at.toLocaleTimeString("ja-JP", JST) : ""} 時点
                  </p>
                </div>
              )}
            </Await>
          </Suspense>
        </Card>
        <Card>
          <h2 className="text-sm font-semibold text-mist/70">外部 API（1.1 秒で失敗）</h2>
          <Suspense fallback={<Skeleton className="mt-3 h-10 w-full" />}>
            <Await resolve={loaderData.flaky} errorElement={<Failed />}>
              {() => null}
            </Await>
          </Suspense>
        </Card>
        <Card className="sm:col-span-2">
          <h2 className="text-sm font-semibold text-mist/70">おすすめ（1.5 秒）</h2>
          <Suspense
            fallback={
              <div className="mt-3 space-y-2">
                <Skeleton className="h-4 w-2/3" />
                <Skeleton className="h-4 w-1/2" />
                <Skeleton className="h-4 w-3/5" />
              </div>
            }
          >
            <Await resolve={loaderData.recommendations}>
              {(items) => (
                <ul id="recommendations" className="mt-3 list-disc space-y-1 pl-5 text-sm text-mist/80">
                  {items.map((i) => (
                    <li key={i}>{i}</li>
                  ))}
                </ul>
              )}
            </Await>
          </Suspense>
        </Card>
      </div>
    </div>
  );
}

function Failed() {
  const error = useAsyncError() as Error;
  return (
    <p id="flaky" className="mt-3 rounded-lg bg-rose-500/10 px-3 py-2 text-sm text-rose-300">
      {error.message}
    </p>
  );
}
