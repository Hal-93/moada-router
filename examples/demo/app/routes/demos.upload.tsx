import { useState } from "react";
import { Form, useBlocker, useNavigation } from "moada-router";
import { Button, Card, DemoHeader, Input } from "../components/ui";
import type { Route } from "./+types/demos.upload";

export const meta = () => [{ title: "アップロード | MoadaRouter" }];

export async function action({ request }: Route.ActionArgs) {
  const form = await request.formData();
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: "ファイルを選んでください" };
  const isText = file.type.startsWith("text/") || /\.(md|json|csv|ts|tsx)$/.test(file.name);
  return {
    name: file.name,
    size: file.size,
    type: file.type || "（不明）",
    preview: isText ? (await file.text()).slice(0, 200) : null,
    comment: String(form.get("comment") ?? ""),
  };
}

export default function Upload({ actionData }: Route.ComponentProps) {
  const [comment, setComment] = useState("");
  const navigation = useNavigation();
  // コメントを書きかけのまま別のページへ移ろうとしたら確認する
  const blocker = useBlocker(({ currentLocation, nextLocation }) => comment !== "" && currentLocation.pathname !== nextLocation.pathname);

  return (
    <div className="space-y-6">
      <DemoHeader title="アップロード" apis={['<Form encType="multipart/form-data">', "request.formData()", "File", "useBlocker"]}>
        ファイルは Rust がバイト列のまま受け取り、サーバーの <code>request.formData()</code> で <code>File</code> になります。JavaScript を切っても同じように動きます。コメントを書きかけで別のページへ移ろうとすると確認が出ます。
      </DemoHeader>
      <Card>
        <Form method="post" encType="multipart/form-data" className="space-y-3" onSubmit={() => setComment("")}>
          <label className="flex cursor-pointer flex-col items-center gap-1 rounded-xl border-2 border-dashed border-white/15 p-6 text-sm text-mist/70 hover:border-brand-500">
            <span className="font-medium text-mist/80">ファイルを選ぶ</span>
            <span className="text-xs">テキストなら中身の先頭も表示します（16MB まで）</span>
            <input type="file" name="file" className="mt-2 text-xs" />
          </label>
          <Input name="comment" placeholder="コメント" value={comment} onChange={(e) => setComment(e.target.value)} />
          <Button type="submit" disabled={navigation.state === "submitting"}>
            {navigation.state === "submitting" ? "送信中…" : "アップロード"}
          </Button>
        </Form>
      </Card>

      {actionData && "error" in actionData ? <p id="upload-error" className="text-sm text-rose-300">{actionData.error}</p> : null}
      {actionData && "name" in actionData ? (
        <Card>
          <dl id="upload-result" className="grid grid-cols-[6rem_1fr] gap-y-1 text-sm">
            <dt className="text-mist/70">ファイル名</dt>
            <dd className="font-medium">{actionData.name}</dd>
            <dt className="text-mist/70">サイズ</dt>
            <dd>{(actionData.size ?? 0).toLocaleString()} バイト</dd>
            <dt className="text-mist/70">種類</dt>
            <dd>{actionData.type}</dd>
            <dt className="text-mist/70">コメント</dt>
            <dd>{actionData.comment || "—"}</dd>
          </dl>
          {actionData.preview ? <pre className="mt-3 overflow-x-auto rounded-lg bg-ink-950/80 p-3 font-mono text-xs text-mist/90">{actionData.preview}</pre> : null}
        </Card>
      ) : null}

      {blocker.state === "blocked" ? (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4" id="blocker">
          <div className="w-full max-w-sm rounded-2xl bg-white/[0.03] p-6 shadow-xl">
            <h2 className="font-semibold text-mist">コメントが送信されていません</h2>
            <p className="mt-1 text-sm text-mist/70">このまま移動すると、書きかけのコメントは失われます。</p>
            <div className="mt-5 flex justify-end gap-2">
              <Button variant="ghost" onClick={() => blocker.reset()}>とどまる</Button>
              <Button onClick={() => blocker.proceed()}>移動する</Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
