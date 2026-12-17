import { Link, useMatch } from "moada-router";
import { getUser } from "../db";
import type { Route } from "./+types/users.$id";

export async function loader({ params }: Route.LoaderArgs) {
  const user = await getUser(Number(params.id));
  if (!user) throw new Response("見つかりません", { status: 404 });
  return { user };
}

// このページの応答ヘッダー
export const headers: Route.HeadersFunction = () => ({ "Cache-Control": "private, max-age=10", "X-Moada-Route": "users.$id" });

export default function User({ loaderData, params }: Route.ComponentProps) {
  const match = useMatch("/users/:id");
  return (
    <section>
      <p id="selected">選択中: {loaderData.user.name}（id={params.id}、useMatch={match?.params.id}）</p>
      <Link to=".." id="back">一覧へ（相対リンク）</Link>
    </section>
  );
}
