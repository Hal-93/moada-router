import { useLoaderData } from "react-router";
import { getUser } from "../db";

export async function loader({ params }: { params: { id: string } }) {
  const user = await getUser(Number(params.id));
  if (!user) throw new Response("見つかりません", { status: 404 });
  return { user };
}

export default function User() {
  const { user } = useLoaderData<typeof loader>();
  return <p>選択中: {user.name}</p>;
}
