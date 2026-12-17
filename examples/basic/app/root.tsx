import { Links, Meta, Outlet, Scripts, ScrollRestoration, NavLink, isRouteErrorResponse, useNavigation } from "moada-router";
import type { Route } from "./+types/root";

let loads = 0;

// 画面遷移のたびに呼ばれるか確かめるための数。パラメータや検索条件が変わらない限り、再実行されない
export async function loader() {
  return { loads: ++loads, startedAt: new Date() };
}

export function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ja">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <Meta />
        <Links />
      </head>
      <body style={{ fontFamily: "system-ui", maxWidth: 640, margin: "40px auto" }}>
        <nav style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
          <NavLink to="/" end>ホーム</NavLink>
          <NavLink to="/users" prefetch="intent">ユーザー</NavLink>
          <NavLink to="/search">検索</NavLink>
          <NavLink to="/stream">ストリーミング</NavLink>
          <NavLink to="/client">clientLoader</NavLink>
          <NavLink to="/upload">アップロード</NavLink>
          <NavLink to="/nowhere">存在しないページ</NavLink>
        </nav>
        {children}
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}

export default function Root({ loaderData }: Route.ComponentProps) {
  const navigation = useNavigation();
  return (
    <div style={{ opacity: navigation.state === "idle" ? 1 : 0.5 }}>
      <p style={{ color: "#888", fontSize: 12 }}>
        root loader: <span id="root-loads">{loaderData.loads}</span> 回目（{loaderData.startedAt instanceof Date ? "Date" : typeof loaderData.startedAt}）
      </p>
      <Outlet />
    </div>
  );
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  if (isRouteErrorResponse(error)) {
    return (
      <main>
        <h1>{error.status} {error.statusText}</h1>
        <p>{String(error.data)}</p>
      </main>
    );
  }
  return (
    <main>
      <h1>エラー</h1>
      <p>{error instanceof Error ? error.message : String(error)}</p>
    </main>
  );
}
