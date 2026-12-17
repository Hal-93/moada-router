import type { Route } from "./+types/about";

export async function loader() {
  return { renderedAt: new Date() };
}

export default function About({ loaderData }: Route.ComponentProps) {
  return (
    <>
      <h1>このアプリについて</h1>
      <p>このページは {loaderData.renderedAt.toLocaleString("ja-JP")} にサーバーで描画されました。</p>
    </>
  );
}
