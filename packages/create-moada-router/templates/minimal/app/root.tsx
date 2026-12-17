import { Links, Meta, NavLink, Outlet, Scripts, ScrollRestoration, isRouteErrorResponse } from "moada-router";
import type { Route } from "./+types/root";

export const links: Route.LinksFunction = () => [{ rel: "icon", href: "/favicon.svg", type: "image/svg+xml" }];

export const meta: Route.MetaFunction = () => [{ title: "{{name}}" }];

export function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ja">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <Meta />
        <Links />
      </head>
      <body>
        {children}
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}

export default function Root() {
  return (
    <>
      <header>
        <NavLink to="/" end>ホーム</NavLink>
        <NavLink to="/about">このアプリについて</NavLink>
      </header>
      <main>
        <Outlet />
      </main>
    </>
  );
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  return (
    <main>
      <h1>{isRouteErrorResponse(error) ? `${error.status} ${error.statusText}` : "エラーが発生しました"}</h1>
      <a href="/">ホームへ戻る</a>
    </main>
  );
}
