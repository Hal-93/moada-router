import { Form } from "moada-router";
import { Button, Card, DemoHeader, Input, Skeleton } from "../components/ui";
import type { Route } from "./+types/demos.client";

// サーバー（Workers は UTC）とブラウザで同じ文字になるよう、時間帯を固定する
const JST = { timeZone: "Asia/Tokyo" } as const;

export const meta = () => [{ title: "clientLoader | MoadaRouter" }];

export async function loader() {
  return { server: "サーバーの loader が返したデータ", renderedAt: new Date() };
}

// ブラウザで実行する loader。serverLoader() でサーバーの loader も呼べる
export async function clientLoader({ serverLoader }: Route.ClientLoaderArgs) {
  const server = await serverLoader();
  const notes = JSON.parse(localStorage.getItem("moada-notes") ?? "[]") as string[];
  return { ...server, notes, screen: `${window.innerWidth} × ${window.innerHeight}` };
}
// 最初の表示でも clientLoader を実行する。それまでは HydrateFallback を出す
clientLoader.hydrate = true as const;

export function HydrateFallback() {
  return (
    <div id="fallback" className="space-y-3">
      <Skeleton className="h-8 w-48" />
      <Skeleton className="h-24 w-full" />
    </div>
  );
}

// サーバーに action はない。ブラウザの localStorage に保存する
export async function clientAction({ request }: Route.ClientActionArgs) {
  const form = await request.formData();
  const notes = JSON.parse(localStorage.getItem("moada-notes") ?? "[]") as string[];
  if (form.get("intent") === "clear") localStorage.removeItem("moada-notes");
  else localStorage.setItem("moada-notes", JSON.stringify([...notes, String(form.get("note"))].slice(-5)));
  return { savedAt: new Date() };
}

export default function ClientPage({ loaderData, actionData }: Route.ComponentProps) {
  return (
    <div className="space-y-6">
      <DemoHeader title="clientLoader / clientAction" apis={["clientLoader", "clientLoader.hydrate", "HydrateFallback", "clientAction", "serverLoader()"]}>
        ブラウザでしか分からない情報（画面の大きさや localStorage）を loader で扱います。サーバーの HTML には骨組み（HydrateFallback）だけが入り、ハイドレーションのあとで中身が埋まります。
      </DemoHeader>
      <div className="grid gap-4 sm:grid-cols-2">
        <Card>
          <h2 className="text-sm font-semibold text-mist/70">サーバーから</h2>
          <p id="server-data" className="mt-2 text-sm text-mist/90">{loaderData.server}</p>
          <p className="mt-1 text-xs text-mist/70">{loaderData.renderedAt.toLocaleString("ja-JP", JST)}（Date のまま届いています）</p>
        </Card>
        <Card>
          <h2 className="text-sm font-semibold text-mist/70">ブラウザから</h2>
          <p id="client-data" className="mt-2 text-sm text-mist/90">画面の大きさ: {loaderData.screen}</p>
        </Card>
      </div>
      <Card>
        <h2 className="text-sm font-semibold text-mist">メモ（localStorage に保存）</h2>
        <Form method="post" className="mt-3 flex gap-2">
          <Input name="note" placeholder="メモを書く" required />
          <Button type="submit" className="shrink-0">保存</Button>
        </Form>
        <ul id="notes" className="mt-3 space-y-1 text-sm text-mist/80">
          {loaderData.notes.map((n, i) => (
            <li key={i} className="rounded-md bg-white/[0.04] px-3 py-1.5">{n}</li>
          ))}
        </ul>
        {loaderData.notes.length ? (
          <Form method="post" className="mt-3">
            <Button variant="ghost" name="intent" value="clear">すべて消す</Button>
          </Form>
        ) : null}
        {actionData ? <p className="mt-2 text-xs text-mist/70">{actionData.savedAt.toLocaleTimeString("ja-JP", JST)} に保存しました</p> : null}
      </Card>
    </div>
  );
}
