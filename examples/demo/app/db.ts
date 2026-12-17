// デモ用のインメモリ DB。状態は JS ワーカーごとに別になる（本番では外部の DB を使う）
export type Task = { id: number; title: string; done: boolean; createdAt: Date; tags: Set<string> };

let nextId = 4;
const tasks: Task[] = [
  { id: 1, title: "loader でデータを読む", done: true, createdAt: new Date("2026-12-01T09:00:00Z"), tags: new Set(["data"]) },
  { id: 2, title: "fetcher で一覧を更新する", done: false, createdAt: new Date("2026-12-05T09:00:00Z"), tags: new Set(["fetcher"]) },
  { id: 3, title: "Tailwind で見た目を整える", done: false, createdAt: new Date("2026-12-09T09:00:00Z"), tags: new Set(["ui"]) },
];

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function listTasks() {
  return tasks.map((t) => ({ ...t, tags: new Set(t.tags) }));
}

export async function addTask(title: string) {
  await sleep(300); // 送信中の表示が見えるように少し待つ
  const task = { id: nextId++, title, done: false, createdAt: new Date(), tags: new Set<string>() };
  tasks.push(task);
  return task;
}

export async function toggleTask(id: number, done: boolean) {
  await sleep(300);
  const t = tasks.find((t) => t.id === id);
  if (t) t.done = done;
}

export async function deleteTask(id: number) {
  await sleep(300);
  const i = tasks.findIndex((t) => t.id === id);
  if (i >= 0) tasks.splice(i, 1);
}

export const FRAMEWORKS = [
  "MoadaRouter", "loader", "action", "useFetcher", "Streaming SSR", "Rust", "V8 isolate", "Tailwind CSS", "TypeScript", "Await",
];
