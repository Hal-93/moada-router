import { Link, Outlet, useLoaderData, Form } from "moada-router";
import { listUsers, addUser } from "../db";

export async function loader() {
  return { users: await listUsers() };
}

export async function action({ request }: { request: Request }) {
  const form = await request.formData();
  await addUser(String(form.get("name")));
  return { ok: true };
}

export default function Users() {
  const { users } = useLoaderData<typeof loader>();
  return (
    <main>
      <h1>ユーザー</h1>
      <ul>
        {users.map((u) => (
          <li key={u.id}>
            <Link to={`/users/${u.id}`}>{u.name}</Link>
          </li>
        ))}
      </ul>
      <Form method="post">
        <input name="name" required />
        <button type="submit">追加</button>
      </Form>
      <Outlet />
    </main>
  );
}
