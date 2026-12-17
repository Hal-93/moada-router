import { Links, Meta, Outlet, Scripts, NavLink, isRouteErrorResponse, useNavigation } from "moada-router";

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
        <nav style={{ display: "flex", gap: 12 }}>
          <NavLink to="/" end>ホーム</NavLink>
          <NavLink to="/users">ユーザー</NavLink>
          <NavLink to="/nowhere">存在しないページ</NavLink>
        </nav>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

export default function Root() {
  const navigation = useNavigation();
  return (
    <div style={{ opacity: navigation.state === "idle" ? 1 : 0.5 }}>
      <Outlet />
    </div>
  );
}

export function ErrorBoundary({ error }: { error: unknown }) {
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
