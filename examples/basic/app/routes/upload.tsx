import { useState } from "react";
import { Form, useBlocker } from "moada-router";
import type { Route } from "./+types/upload";

export const meta = () => [{ title: "アップロード | MoadaRouter" }];

export async function action({ request }: Route.ActionArgs) {
  const form = await request.formData();
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: "ファイルを選んでください" };
  const text = await file.text();
  return { name: file.name, size: file.size, type: file.type, head: text.slice(0, 40), note: String(form.get("note") ?? "") };
}

export default function Upload({ actionData }: Route.ComponentProps) {
  const [note, setNote] = useState("");
  // メモを書きかけのまま別のページへ移ろうとしたら止める
  const blocker = useBlocker(({ currentLocation, nextLocation }) => note !== "" && currentLocation.pathname !== nextLocation.pathname);
  return (
    <main>
      <h1>アップロード（multipart/form-data）</h1>
      <Form method="post" encType="multipart/form-data" onSubmit={() => setNote("")}>
        <input type="file" name="file" />
        <input name="note" placeholder="メモ" value={note} onChange={(e) => setNote(e.target.value)} />
        <button type="submit">送信</button>
      </Form>
      {actionData && "error" in actionData ? <p id="upload-error">{actionData.error}</p> : null}
      {actionData && "name" in actionData ? (
        <p id="upload-result">
          {actionData.name}（{actionData.size} バイト、{actionData.type}）: {actionData.head} / メモ: {actionData.note}
        </p>
      ) : null}
      {blocker.state === "blocked" ? (
        <div id="blocker">
          メモが保存されていません。移動しますか？
          <button onClick={() => blocker.proceed()}>移動する</button>
          <button onClick={() => blocker.reset()}>とどまる</button>
        </div>
      ) : null}
    </main>
  );
}
