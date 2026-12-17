import { Form, Link, Outlet, useFetcher, useNavigation, data } from "moada-router";
import { listUsers, addUser, deleteUser } from "../db";
import type { Route } from "./+types/users";

export const meta: Route.MetaFunction = ({ loaderData }) => [{ title: `ユーザー（${loaderData?.users.length ?? 0} 人）| MoadaRouter` }];

export async function loader() {
  const users = await listUsers();
  // Date・Set・Map もそのままブラウザに届く
  return { users, byInitial: new Map(users.map((u) => [u.name[0], u.id])) };
}

export async function action({ request }: Route.ActionArgs) {
  const form = await request.formData();
  if (form.get("intent") === "delete") {
    await deleteUser(Number(form.get("id")));
    return { deleted: Number(form.get("id")) };
  }
  const name = String(form.get("name") ?? "").trim();
  if (!name) return data({ error: "名前を入力してください" }, 400);
  const user = await addUser(name);
  return { added: user.name };
}

export default function Users({ loaderData, actionData }: Route.ComponentProps) {
  const { users, byInitial } = loaderData;
  const navigation = useNavigation();
  return (
    <main>
      <h1>ユーザー</h1>
      <ul id="users">
        {users.map((u) => (
          <UserRow key={u.id} user={u} />
        ))}
      </ul>
      <p id="initials">頭文字: {[...byInitial.keys()].join(", ")}</p>
      <Form method="post">
        <input name="name" />
        <button type="submit">{navigation.state === "submitting" ? "追加中…" : "追加"}</button>
      </Form>
      {actionData && "error" in actionData ? <p id="action-error">{actionData.error}</p> : null}
      {actionData && "added" in actionData ? <p id="action-added">{actionData.added} を追加しました</p> : null}
      <Outlet />
    </main>
  );
}

function UserRow({ user }: { user: { id: number; name: string; createdAt: Date; tags: Set<string> } }) {
  // URL を変えずに送信する。送信中はこの行だけ薄くなる
  const fetcher = useFetcher();
  const busy = fetcher.state !== "idle";
  return (
    <li style={{ opacity: busy ? 0.4 : 1 }}>
      <Link to={`/users/${user.id}`}>{user.name}</Link>{" "}
      <small className="created">{user.createdAt.toISOString().slice(0, 10)}</small>{" "}
      {user.tags.has("admin") ? <small>管理者</small> : null}{" "}
      <fetcher.Form method="post" style={{ display: "inline" }}>
        <input type="hidden" name="id" value={user.id} />
        <button name="intent" value="delete" className="delete">
          削除
        </button>
      </fetcher.Form>
    </li>
  );
}
