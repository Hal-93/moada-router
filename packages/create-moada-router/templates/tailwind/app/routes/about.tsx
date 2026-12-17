import type { Route } from "./+types/about";

export const meta: Route.MetaFunction = () => [{ title: "このアプリについて" }];

export async function loader() {
  return { renderedAt: new Date(), runtime: "Rust + V8" };
}

export default function About({ loaderData }: Route.ComponentProps) {
  return (
    <div className="space-y-4">
      <h1 className="text-3xl font-bold tracking-tight text-slate-900">このアプリについて</h1>
      <p className="text-slate-600">
        このページは {loaderData.runtime} で描画されました（{loaderData.renderedAt.toLocaleString("ja-JP")}）。loader が返した <code>Date</code> は、ブラウザにも <code>Date</code> のまま届きます。
      </p>
    </div>
  );
}
