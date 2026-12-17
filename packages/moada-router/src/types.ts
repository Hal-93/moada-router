// moada-router の型（サーバーとブラウザで共通）
import type * as React from "react";

export type RouteManifestEntry = {
  id: string;
  parentId: string | null;
  path: string | null;
  index: boolean;
  file: string;
  /** サーバーに loader / action があるか（ブラウザが不要な通信を省くのに使う） */
  hasLoader?: boolean;
  hasAction?: boolean;
};

export type RouteMatch = {
  routeId: string;
  params: Record<string, string>;
  pathname: string;
};

export type Params<K extends string = string> = { readonly [key in K]: string | undefined };

export type Location = {
  pathname: string;
  search: string;
  hash: string;
  /** navigate(to, { state }) や <Link state> で渡した値 */
  state: unknown;
  /** 履歴の項目ごとに一意な値 */
  key: string;
};

export type NavigationType = "POP" | "PUSH" | "REPLACE";

export type MetaDescriptor =
  | { title: string }
  | { name: string; content: string }
  | { property: string; content: string }
  | { httpEquiv: string; content: string }
  | { charSet: string }
  | { "script:ld+json": unknown }
  | { tagName: "meta" | "link"; [key: string]: string }
  | Record<string, unknown>;

export type LinkDescriptor = Record<string, string | undefined>;

/** loader / action に渡す値。context は今のところ空のオブジェクト */
export type AppLoadContext = Record<string, unknown>;

export type LoaderFunctionArgs<P = Record<string, string | undefined>> = {
  request: Request;
  params: P;
  context: AppLoadContext;
};
export type ActionFunctionArgs<P = Record<string, string | undefined>> = LoaderFunctionArgs<P>;
/** 互換のための別名 */
export type LoaderArgs<P = Record<string, string | undefined>> = LoaderFunctionArgs<P>;

export type ClientLoaderFunctionArgs<P = Record<string, string | undefined>, D = unknown> = {
  request: Request;
  params: P;
  /** サーバーの loader を呼ぶ */
  serverLoader: () => Promise<D>;
};
export type ClientActionFunctionArgs<P = Record<string, string | undefined>, D = unknown> = {
  request: Request;
  params: P;
  /** サーバーの action を呼ぶ */
  serverAction: () => Promise<D>;
};

export type ShouldRevalidateFunctionArgs = {
  currentUrl: URL;
  currentParams: Record<string, string | undefined>;
  nextUrl: URL;
  nextParams: Record<string, string | undefined>;
  formMethod?: string;
  formAction?: string;
  formEncType?: string;
  formData?: FormData;
  text?: string;
  json?: unknown;
  actionStatus?: number;
  actionResult?: unknown;
  defaultShouldRevalidate: boolean;
};

export type HeadersArgs = {
  loaderHeaders: Headers;
  parentHeaders: Headers;
  actionHeaders: Headers;
  errorHeaders: Headers | undefined;
};

export type UIMatch<D = unknown, H = unknown> = {
  id: string;
  pathname: string;
  params: Record<string, string | undefined>;
  /** @deprecated loaderData を使ってください */
  data: D;
  loaderData: D;
  handle: H;
};

export type MetaArgs<D = any> = {
  data: D;
  loaderData: D;
  params: Record<string, string | undefined>;
  location: Location;
  matches: (UIMatch & { meta: MetaDescriptor[] })[];
  error?: unknown;
};

type Fn = (...args: any[]) => any;

export type RouteModule = {
  default?: React.ComponentType<any>;
  ErrorBoundary?: React.ComponentType<any>;
  HydrateFallback?: React.ComponentType<any>;
  Layout?: React.ComponentType<{ children: React.ReactNode }>;
  meta?: (args: MetaArgs) => MetaDescriptor[] | undefined;
  links?: () => LinkDescriptor[];
  headers?: (args: HeadersArgs) => HeadersInit;
  loader?: Fn;
  action?: Fn;
  clientLoader?: Fn & { hydrate?: boolean };
  clientAction?: Fn;
  shouldRevalidate?: (args: ShouldRevalidateFunctionArgs) => boolean;
  handle?: unknown;
};

/** サーバーからブラウザへ渡す状態。loaderData などの値は描画時には復元済み */
export type RouterState = {
  location: Location;
  matches: RouteMatch[];
  loaderData: Record<string, unknown>;
  actionData: unknown;
  actionRouteId: string | null;
  errors: Record<string, unknown> | null;
  entry: string;
};

export type FormMethod = "get" | "post" | "put" | "patch" | "delete" | "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
export type FormEncType = "application/x-www-form-urlencoded" | "multipart/form-data" | "application/json" | "text/plain";

export type Submission = {
  formMethod: string;
  formAction: string;
  formEncType: string;
  formData?: FormData;
  json?: unknown;
  text?: string;
};

export type Navigation =
  | { state: "idle"; location: undefined; formMethod: undefined; formAction: undefined; formEncType: undefined; formData: undefined; json: undefined; text: undefined }
  | ({ state: "loading"; location: Location } & Partial<Submission>)
  | ({ state: "submitting"; location: Location } & Submission);

export type Fetcher<D = any> = {
  state: "idle" | "loading" | "submitting";
  data: D | undefined;
  formMethod?: string;
  formAction?: string;
  formEncType?: string;
  formData?: FormData;
  json?: unknown;
  text?: string;
};

export type NavigateOptions = {
  replace?: boolean;
  state?: unknown;
  preventScrollReset?: boolean;
  relative?: "route" | "path";
  flushSync?: boolean;
  viewTransition?: boolean;
};

export type SubmitTarget =
  | HTMLFormElement
  | HTMLButtonElement
  | HTMLInputElement
  | FormData
  | URLSearchParams
  | Record<string, unknown>
  | unknown[]
  | string
  | null;

export type SubmitOptions = {
  method?: FormMethod;
  action?: string;
  encType?: FormEncType;
  replace?: boolean;
  state?: unknown;
  preventScrollReset?: boolean;
  relative?: "route" | "path";
  navigate?: boolean;
  fetcherKey?: string;
  flushSync?: boolean;
  viewTransition?: boolean;
};

export type BlockerFunction = (args: { currentLocation: Location; nextLocation: Location; historyAction: NavigationType }) => boolean;
export type Blocker =
  | { state: "unblocked"; reset: undefined; proceed: undefined; location: undefined }
  | { state: "blocked"; reset: () => void; proceed: () => void; location: Location }
  | { state: "proceeding"; reset: undefined; proceed: undefined; location: Location };

/** フックとコンポーネントが使うルーターの操作。サーバーでは何もしない */
export interface RouterApi {
  /** `to` は解決済みの絶対パス、または履歴を進める数 */
  navigate(to: string | number, opts?: NavigateOptions): Promise<void>;
  submit(target: SubmitTarget, opts: SubmitOptions & { action: string }, routeIndex: number): Promise<void>;
  fetcherLoad(key: string, href: string, routeIndex: number): Promise<void>;
  fetcherSubmit(key: string, target: SubmitTarget, opts: SubmitOptions & { action: string }, routeIndex: number): Promise<void>;
  fetcherDelete(key: string): void;
  revalidate(): Promise<void>;
  prefetch(href: string): void;
  getBlocker(key: string, fn: BlockerFunction | boolean): void;
  deleteBlocker(key: string): void;
}

export type RouterContextValue = {
  state: RouterState;
  /** ルート一覧。毎回送らずに済むよう、クライアントバンドルに埋め込む */
  routes: RouteManifestEntry[];
  /** ページに読み込むスタイルシート（app/app.css とルートから import した CSS） */
  css: string[];
  modules: Record<string, RouteModule>;
  navigation: Navigation;
  navigationType: NavigationType;
  fetchers: Map<string, Fetcher>;
  blockers: Map<string, Blocker>;
  revalidation: "idle" | "loading";
  /** ハイドレーション直後に clientLoader を待っているルート（HydrateFallback を描く） */
  hydrating: Set<string> | null;
  router: RouterApi;
  /** __moada_state スクリプトの中身。ハイドレーション時に同じ文字列を描画するため保持する */
  stateScript: string;
};

// ---------- ルートの型（+types が使う） ----------

export declare class DataWithResponseInitType<T> {
  data: T;
  init?: ResponseInit;
}
type UnwrapData<T> = T extends { readonly __moadaData: true; data: infer D } ? D : T extends Response ? never : T;
export type SerializeFrom<T> = T extends Fn ? UnwrapData<Awaited<ReturnType<T>>> : UnwrapData<Awaited<T>>;

type ServerData<M> = M extends { loader: infer L extends Fn } ? SerializeFrom<L> : undefined;
type ClientData<M> = M extends { clientLoader: infer L extends Fn } ? SerializeFrom<L> : never;
export type RouteLoaderData<M> = [ClientData<M>] extends [never] ? ServerData<M> : ClientData<M>;
type ServerActionData<M> = M extends { action: infer A extends Fn } ? SerializeFrom<A> : undefined;
type ClientActionData<M> = M extends { clientAction: infer A extends Fn } ? SerializeFrom<A> : never;
export type RouteActionData<M> = [ClientActionData<M>] extends [never] ? ServerActionData<M> : ClientActionData<M>;

export type RouteComponentProps<P, M> = {
  params: P;
  loaderData: RouteLoaderData<M>;
  actionData: RouteActionData<M> | undefined;
  matches: UIMatch[];
};
export type RouteErrorBoundaryProps<P, M> = {
  params: P;
  error: unknown;
  loaderData: RouteLoaderData<M> | undefined;
  actionData: RouteActionData<M> | undefined;
};
export type RouteHydrateFallbackProps<P, M> = {
  params: P;
  loaderData: RouteLoaderData<M> | undefined;
  actionData: RouteActionData<M> | undefined;
};
