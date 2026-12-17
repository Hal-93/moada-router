import { Form, data, useNavigation } from "moada-router";
import type { Route } from "./+types/_index";

// この一覧はメモリに置いているので、サーバーを再起動すると消えます
const messages: { id: number; text: string }[] = [{ id: 1, text: "MoadaRouter へようこそ！" }];

export async function loader() {
  return { messages };
}

export async function action({ request }: Route.ActionArgs) {
  const text = String((await request.formData()).get("text") ?? "").trim();
  if (!text) return data({ error: "メッセージを入力してください" }, 400);
  messages.push({ id: messages.length + 1, text });
  return { ok: true };
}

export default function Home({ loaderData, actionData }: Route.ComponentProps) {
  const navigation = useNavigation();
  return (
    <>
      <h1>ようこそ</h1>
      <p>
        <code>app/routes/_index.tsx</code> を編集して保存すると、ページが自動で更新されます。
      </p>
      <Form method="post">
        <input name="text" placeholder="ひとこと書く" />
        <button disabled={navigation.state === "submitting"}>送信</button>
      </Form>
      {actionData && "error" in actionData ? <p className="error">{actionData.error}</p> : null}
      <ul>
        {loaderData.messages.map((m) => (
          <li key={m.id}>{m.text}</li>
        ))}
      </ul>
    </>
  );
}
