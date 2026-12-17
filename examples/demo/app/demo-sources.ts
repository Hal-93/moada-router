// 各デモの要点のコード（「コードを見る」に出す）。実際のルートファイルから抜き出したもの
export const DEMO_SOURCES: Record<string, { file: string; code: string }> = {
  tasks: {
    file: "app/routes/demos.tasks.tsx",
    code: `export async function action({ request }: Route.ActionArgs) {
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
      await addTask(title);
      return { ok: true };
    }
  }
}

function TaskRow({ task }: { task: Task }) {
  const fetcher = useFetcher();
  // 送信中は、送った値を表示に使う（楽観的更新）
  const done = fetcher.formData?.get("intent") === "toggle"
    ? fetcher.formData.get("done") === "true"
    : task.done;
  return (
    <fetcher.Form method="post">
      <input type="hidden" name="id" value={task.id} />
      <button name="intent" value="toggle">{done ? "✓" : "○"}</button>
    </fetcher.Form>
  );
}`,
  },
  stream: {
    file: "app/routes/demos.stream.tsx",
    code: `export async function loader({ request }: Route.LoaderArgs) {
  const { now } = await (await fetch(new URL("/api/time", request.url))).json();
  // await しない Promise は、HTML を先に返したあとで届く
  const stats = sleep(700).then(() => ({ visitors: 1284, at: new Date() }));
  const flaky = sleep(1100).then(() => { throw new Error("タイムアウト"); });
  return { now, stats, flaky };
}

export default function Stream({ loaderData }: Route.ComponentProps) {
  return (
    <Suspense fallback={<Skeleton />}>
      <Await resolve={loaderData.stats} errorElement={<Failed />}>
        {(s) => <p>{s.visitors.toLocaleString()}</p>}
      </Await>
    </Suspense>
  );
}`,
  },
  search: {
    file: "app/routes/demos.search.tsx",
    code: `export async function loader({ request }: Route.LoaderArgs) {
  const q = new URL(request.url).searchParams.get("q") ?? "";
  return { q, results: FRAMEWORKS.filter((f) => f.toLowerCase().includes(q.toLowerCase())) };
}

export default function Search({ loaderData }: Route.ComponentProps) {
  const [params, setParams] = useSearchParams();
  const revalidator = useRevalidator();
  const time = useFetcher<{ now: string }>();
  return (
    <>
      <input
        defaultValue={params.get("q") ?? ""}
        onChange={(e) => setParams({ q: e.target.value }, { replace: true })}
      />
      <button onClick={() => revalidator.revalidate()}>revalidate()</button>
      <button onClick={() => time.load("/api/time")}>時刻を取得</button>
    </>
  );
}`,
  },
  client: {
    file: "app/routes/demos.client.tsx",
    code: `export async function clientLoader({ serverLoader }: Route.ClientLoaderArgs) {
  const server = await serverLoader();
  const notes = JSON.parse(localStorage.getItem("moada-notes") ?? "[]");
  return { ...server, notes, screen: \`\${innerWidth} × \${innerHeight}\` };
}
clientLoader.hydrate = true as const;

export function HydrateFallback() {
  return <Skeleton />; // サーバーの HTML にはこれが入る
}

export async function clientAction({ request }: Route.ClientActionArgs) {
  const form = await request.formData();
  localStorage.setItem("moada-notes", JSON.stringify([...notes, form.get("note")]));
  return { savedAt: new Date() };
}`,
  },
  upload: {
    file: "app/routes/demos.upload.tsx",
    code: `export async function action({ request }: Route.ActionArgs) {
  const form = await request.formData();
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: "ファイルを選んでください" };
  return { name: file.name, size: file.size, preview: (await file.text()).slice(0, 200) };
}

export default function Upload() {
  const [comment, setComment] = useState("");
  const blocker = useBlocker(({ currentLocation, nextLocation }) =>
    comment !== "" && currentLocation.pathname !== nextLocation.pathname);
  return (
    <Form method="post" encType="multipart/form-data">
      <input type="file" name="file" />
      <input name="comment" value={comment} onChange={(e) => setComment(e.target.value)} />
    </Form>
  );
}`,
  },
  errors: {
    file: "app/routes/demos.errors.tsx",
    code: `export async function loader({ request }: Route.LoaderArgs) {
  const kind = new URL(request.url).searchParams.get("fail");
  if (kind === "404") throw data({ message: "その商品はありません" }, 404);
  if (kind === "crash") throw new Error("データベースに接続できません");
  return { ok: true };
}

// このルートで起きたエラーだけを、ここで受け止める（外側の画面はそのまま）
export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  if (isRouteErrorResponse(error)) {
    return <p>{error.status}: {error.data.message}</p>;
  }
  // 本番では中身を隠し "Unexpected Server Error" になる
  return <p>{error instanceof Error ? error.message : "不明なエラー"}</p>;
}`,
  },
};
