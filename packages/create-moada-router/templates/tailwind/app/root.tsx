import { Links, Meta, NavLink, Outlet, Scripts, ScrollRestoration, isRouteErrorResponse, useNavigation } from "moada-router";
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
      <body className="min-h-screen bg-slate-50 font-sans text-slate-800 antialiased">
        {children}
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}

export default function Root() {
  const navigation = useNavigation();
  return (
    <>
      {navigation.state !== "idle" ? <div className="fixed inset-x-0 top-0 z-50 h-0.5 animate-pulse bg-brand-500" /> : null}
      <header className="border-b border-slate-200 bg-white/80 backdrop-blur">
        <nav className="mx-auto flex max-w-3xl items-center gap-6 px-4 py-3 text-sm">
          <span className="font-semibold text-slate-900">{{name}}</span>
          {[
            ["/", "ホーム"],
            ["/about", "このアプリについて"],
          ].map(([to, label]) => (
            <NavLink key={to} to={to} end prefetch="intent" className={({ isActive }) => (isActive ? "text-brand-600" : "text-slate-500 hover:text-slate-900")}>
              {label}
            </NavLink>
          ))}
        </nav>
      </header>
      <main className="mx-auto max-w-3xl px-4 py-12">
        <Outlet />
      </main>
    </>
  );
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  const notFound = isRouteErrorResponse(error) && error.status === 404;
  return (
    <main className="mx-auto max-w-3xl px-4 py-24 text-center">
      <p className="text-6xl font-bold text-brand-600">{isRouteErrorResponse(error) ? error.status : "500"}</p>
      <h1 className="mt-4 text-xl font-semibold">{notFound ? "ページが見つかりません" : "エラーが発生しました"}</h1>
      <a href="/" className="mt-8 inline-block text-sm text-brand-600 hover:underline">
        ホームへ戻る
      </a>
    </main>
  );
}
