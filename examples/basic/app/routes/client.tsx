import { Form } from "moada-router";
import type { Route } from "./+types/client";

export async function loader() {
  return { server: "サーバーの loader のデータ", at: new Date() };
}

// ブラウザで実行する loader。serverLoader() でサーバーの loader も呼べる
export async function clientLoader({ serverLoader }: Route.ClientLoaderArgs) {
  const server = await serverLoader();
  return { ...server, client: `ブラウザで追加（幅 ${window.innerWidth}px）` };
}
// 最初の表示（ハイドレーション）でも clientLoader を実行する。その間は HydrateFallback を出す
clientLoader.hydrate = true as const;

export function HydrateFallback() {
  return <p id="fallback">clientLoader を実行中…</p>;
}

// サーバーに action はない。ブラウザだけで処理する
export async function clientAction({ request }: Route.ClientActionArgs) {
  const form = await request.formData();
  return { echoed: String(form.get("text")), at: new Date() };
}

export default function ClientPage({ loaderData, actionData }: Route.ComponentProps) {
  return (
    <main>
      <h1>clientLoader / clientAction</h1>
      <p id="server-data">{loaderData.server}（{loaderData.at instanceof Date ? "Date" : "?"}）</p>
      <p id="client-data">{loaderData.client}</p>
      <Form method="post">
        <input name="text" defaultValue="こんにちは" />
        <button type="submit">clientAction へ送信</button>
      </Form>
      {actionData ? <p id="echoed">返ってきた値: {actionData.echoed}</p> : null}
    </main>
  );
}
