import { Form, data, useNavigation } from "moada-router";
import { useEffect, useRef } from "react";
import type { Route } from "./+types/_index";

// この一覧はメモリに置いているので、サーバーを再起動すると消えます。実際のアプリでは DB を使ってください
const messages: { id: number; text: string; at: Date }[] = [{ id: 1, text: "MoadaRouter へようこそ！", at: new Date() }];

export async function loader() {
  return { messages: messages.slice().reverse() };
}

export async function action({ request }: Route.ActionArgs) {
  const form = await request.formData();
  const text = String(form.get("text") ?? "").trim();
  if (!text) return data({ error: "メッセージを入力してください" }, 400);
  messages.push({ id: messages.length + 1, text: text.slice(0, 140), at: new Date() });
  return { ok: true };
}

export default function Home({ loaderData, actionData }: Route.ComponentProps) {
  const navigation = useNavigation();
  const sending = navigation.state === "submitting";
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (!sending && actionData && "ok" in actionData) form.current?.reset();
  }, [sending, actionData]);

  return (
    <div className="space-y-10">
      <section>
        <h1 className="text-4xl font-bold tracking-tight text-slate-900">
          ようこそ、<span className="bg-gradient-to-r from-brand-600 to-fuchsia-500 bg-clip-text text-transparent">MoadaRouter</span> へ
        </h1>
        <p className="mt-3 text-slate-600">
          <code className="rounded bg-slate-100 px-1.5 py-0.5 text-sm">app/routes/_index.tsx</code> を編集して保存すると、ページが自動で更新されます。
        </p>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="font-semibold text-slate-900">ひとことボード</h2>
        <p className="mt-1 text-sm text-slate-500">loader で読み、action で書き込む例です。</p>
        <Form ref={form} method="post" className="mt-4 flex gap-2">
          <input
            name="text"
            placeholder="ひとこと書く"
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100"
          />
          <button disabled={sending} className="shrink-0 rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-60">
            {sending ? "送信中…" : "送信"}
          </button>
        </Form>
        {actionData && "error" in actionData ? <p className="mt-2 text-sm text-rose-600">{actionData.error}</p> : null}
        <ul className="mt-4 divide-y divide-slate-100">
          {loaderData.messages.map((m) => (
            <li key={m.id} className="flex items-baseline justify-between gap-4 py-2.5 text-sm">
              <span>{m.text}</span>
              <time className="shrink-0 text-xs text-slate-400">{m.at.toLocaleTimeString("ja-JP")}</time>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
