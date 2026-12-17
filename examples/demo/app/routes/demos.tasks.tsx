import { Form, data, useFetcher, useNavigation } from "moada-router";
import { useEffect, useRef } from "react";
import { addTask, deleteTask, listTasks, toggleTask, type Task } from "../db";
import { Button, Card, DemoHeader, Input } from "../components/ui";
import type { Route } from "./+types/demos.tasks";

// サーバー（Workers は UTC）とブラウザで同じ文字になるよう、時間帯を固定する
const JST = { timeZone: "Asia/Tokyo" } as const;

export const meta: Route.MetaFunction = ({ loaderData }) => [
  { title: `タスク（残り ${loaderData?.tasks.filter((t) => !t.done).length ?? 0} 件）| MoadaRouter` },
];

export async function loader() {
  return { tasks: await listTasks() };
}

export async function action({ request }: Route.ActionArgs) {
  const form = await request.formData();
  switch (form.get("intent")) {
    case "toggle":
      await toggleTask(Number(form.get("id")), form.get("done") === "true");
      return { ok: true };
    case "delete":
      await deleteTask(Number(form.get("id")));
      return { ok: true };
    default: {
      const title = String(form.get("title") ?? "").trim();
      if (!title) return data({ error: "タスク名を入力してください" }, 400);
      if (title.length > 40) return data({ error: "40 文字以内で入力してください" }, 400);
      await addTask(title);
      return { ok: true };
    }
  }
}

export default function Tasks({ loaderData, actionData }: Route.ComponentProps) {
  const navigation = useNavigation();
  const adding = navigation.state === "submitting" && navigation.formData?.get("intent") == null;
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (navigation.state === "idle" && actionData && !("error" in actionData)) formRef.current?.reset();
  }, [navigation.state, actionData]);
  const left = loaderData.tasks.filter((t) => !t.done).length;

  return (
    <div className="space-y-6">
      <DemoHeader title="タスク管理" apis={["loader", "action", "<Form>", "useNavigation", "useFetcher", "data()", "meta"]}>
        追加は <code>&lt;Form&gt;</code>、完了の切り替えと削除は <code>useFetcher</code> で URL を変えずに送信します。完了の切り替えは返事を待たずに画面を先に変える「楽観的更新」です。タブのタイトルも loader のデータから作っています。
      </DemoHeader>

      <Card>
        <Form ref={formRef} method="post" className="flex gap-2">
          <Input name="title" placeholder="新しいタスク" aria-label="新しいタスク" />
          <Button type="submit" disabled={adding} className="shrink-0">
            {adding ? "追加中…" : "追加"}
          </Button>
        </Form>
        {actionData && "error" in actionData ? (
          <p id="task-error" className="mt-2 text-sm text-rose-300">
            {actionData.error}
          </p>
        ) : null}

        <ul id="tasks" className="mt-4 divide-y divide-white/5">
          {loaderData.tasks.map((t) => (
            <TaskRow key={t.id} task={t} />
          ))}
          {adding ? (
            <li className="flex items-center gap-3 py-3 text-mist/55">
              <span className="size-5 rounded-full border-2 border-dashed border-white/15" />
              {String(navigation.formData?.get("title"))}
            </li>
          ) : null}
        </ul>
        <p className="mt-3 text-xs text-mist/70">残り {left} 件 / 全 {loaderData.tasks.length} 件</p>
      </Card>
    </div>
  );
}

function TaskRow({ task }: { task: Task }) {
  const fetcher = useFetcher();
  // 送信中は、送った値を表示に使う（楽観的更新）
  const done = fetcher.formData?.get("intent") === "toggle" ? fetcher.formData.get("done") === "true" : task.done;
  const deleting = fetcher.formData?.get("intent") === "delete";
  if (deleting) return null;
  return (
    <li className="group flex items-center gap-3 py-3">
      <fetcher.Form method="post">
        <input type="hidden" name="id" value={task.id} />
        <input type="hidden" name="done" value={String(!done)} />
        <button
          name="intent"
          value="toggle"
          aria-label={done ? "未完了に戻す" : "完了にする"}
          className={`grid size-5 place-items-center rounded-full border-2 transition ${done ? "border-brand-500 bg-brand-500 text-white" : "border-white/15 hover:border-brand-500"}`}
        >
          {done ? <svg viewBox="0 0 16 16" className="size-3" fill="currentColor"><path d="M6.2 11.4 2.8 8l1-1 2.4 2.4 6-6 1 1z" /></svg> : null}
        </button>
      </fetcher.Form>
      <div className="min-w-0 flex-1">
        <p className={`truncate text-sm ${done ? "text-mist/55 line-through" : "text-mist/90"}`}>{task.title}</p>
        <p className="text-xs text-mist/55">
          {task.createdAt.toLocaleDateString("ja-JP", JST)} 作成
          {[...task.tags].map((tag) => (
            <span key={tag} className="ml-2 rounded bg-white/[0.06] px-1.5 py-0.5 text-mist/70">
              {tag}
            </span>
          ))}
        </p>
      </div>
      {fetcher.state !== "idle" ? <span className="text-xs text-mist/55">保存中…</span> : null}
      <fetcher.Form method="post">
        <input type="hidden" name="id" value={task.id} />
        <button name="intent" value="delete" className="rounded-md px-2 py-1 text-xs text-mist/55 opacity-0 transition group-hover:opacity-100 hover:bg-rose-500/10 hover:text-rose-300">
          削除
        </button>
      </fetcher.Form>
    </li>
  );
}
