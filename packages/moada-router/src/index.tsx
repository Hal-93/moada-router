// moada-router：ルートモジュールから使うコンポーネントとフック（サーバーとブラウザで共通）
import * as React from "react";
import { createPath, matchPath, resolveTo, type Path, type PathPattern } from "./matcher";
import { decode } from "./serialize";
import type {
  Blocker,
  BlockerFunction,
  Fetcher,
  FormEncType,
  FormMethod,
  Location,
  MetaDescriptor,
  NavigateOptions,
  Navigation,
  NavigationType,
  RouterContextValue,
  RouterState,
  SubmitOptions,
  SubmitTarget,
  UIMatch,
} from "./types";

export * from "./types";
export { matchPath, generatePath, resolveTo as resolvePath, createPath, parsePath } from "./matcher";
export type { Path, PathPattern, PathMatch } from "./matcher";

export const IDLE: Navigation = {
  state: "idle",
  location: undefined,
  formMethod: undefined,
  formAction: undefined,
  formEncType: undefined,
  formData: undefined,
  json: undefined,
  text: undefined,
};
export const IDLE_FETCHER: Fetcher = { state: "idle", data: undefined };
const UNBLOCKED: Blocker = { state: "unblocked", reset: undefined, proceed: undefined, location: undefined };

// ---------- エラー ----------

export type ErrorResponse = { status: number; statusText: string; data: unknown; internal?: boolean };

export function isRouteErrorResponse(e: unknown): e is ErrorResponse {
  return !!e && typeof e === "object" && (e as any).__moadaRouteError === true;
}

export function routeErrorResponse(status: number, statusText: string, data: unknown): ErrorResponse {
  return { status, statusText, data, __moadaRouteError: true } as ErrorResponse;
}

// ---------- loader / action のヘルパー ----------

export function redirect(url: string, init: number | ResponseInit = 302) {
  const status = typeof init === "number" ? init : init.status ?? 302;
  const headers = new Headers(typeof init === "number" ? undefined : init.headers);
  headers.set("location", url);
  return new Response(null, { status, headers });
}

/** ブラウザでクライアント遷移せず、ページ全体を読み込み直すリダイレクト */
export function redirectDocument(url: string, init: number | ResponseInit = 302) {
  const res = redirect(url, init);
  res.headers.set("x-moada-reload-document", "true");
  return res;
}

/** 履歴を積まずに置き換えるリダイレクト */
export function replace(url: string, init: number | ResponseInit = 302) {
  const res = redirect(url, init);
  res.headers.set("x-moada-replace", "true");
  return res;
}

export class DataWithResponseInit<T> {
  readonly __moadaData = true as const;
  constructor(
    public data: T,
    public init?: ResponseInit,
  ) {}
}
export function data<T>(value: T, init?: number | ResponseInit) {
  return new DataWithResponseInit(value, typeof init === "number" ? { status: init } : init);
}

// ---------- コンテキスト ----------

export const RouterContext = React.createContext<RouterContextValue | null>(null);
const RouteIndexContext = React.createContext(0);
const RouteErrorContext = React.createContext<unknown>(undefined);
const OutletContext = React.createContext<unknown>(undefined);

function useRouter() {
  const ctx = React.useContext(RouterContext);
  if (!ctx) throw new Error("MoadaRouter のコンテキスト外でフックが呼ばれました");
  return ctx;
}

export function useInRouterContext() {
  return React.useContext(RouterContext) !== null;
}

function useRouteIndex() {
  return React.useContext(RouteIndexContext);
}

function useCurrentMatch() {
  const { state } = useRouter();
  return state.matches[useRouteIndex()];
}

/** 相対パスを、このルートを起点に解決する関数 */
function useResolver() {
  const { state } = useRouter();
  const index = useRouteIndex();
  const pathnames = state.matches.slice(0, index + 1).map((m) => m.pathname);
  const key = pathnames.join("\0");
  const current = state.location.pathname;
  return React.useCallback(
    (to: string | Partial<Path>, relative?: "route" | "path") => resolveTo(to, key.split("\0"), current, relative),
    [key, current],
  );
}

// ---------- 描画 ----------

/** ルート全体を描画する。root の Layout があればそれで包む */
export function RouterView() {
  const { state, modules } = useRouter();
  const root = modules[state.matches[0]?.routeId ?? "root"];
  const Layout = root?.Layout;
  const tree = <RouteAt index={0} />;
  return Layout ? <Layout>{tree}</Layout> : tree;
}

// 同じ状態に対しては 1 回だけ作る（ルートごとのコンポーネントに渡すので）
const uiMatchCache = new WeakMap<RouterState, UIMatch[]>();
function uiMatches(ctx: RouterContextValue): UIMatch[] {
  const { state, modules } = ctx;
  let cached = uiMatchCache.get(state);
  if (cached) return cached;
  cached = state.matches.map((m) => ({
    id: m.routeId,
    pathname: m.pathname,
    params: m.params,
    data: state.loaderData[m.routeId],
    loaderData: state.loaderData[m.routeId],
    handle: modules[m.routeId]?.handle,
  }));
  uiMatchCache.set(state, cached);
  return cached;
}

function RouteAt({ index }: { index: number }) {
  const ctx = useRouter();
  const { state, modules } = ctx;
  const match = state.matches[index];
  if (!match) return null;
  const id = match.routeId;
  const mod = modules[id] ?? {};
  const error = state.errors?.[id];
  const loaderData = state.loaderData[id];
  const actionData = state.actionRouteId === id ? state.actionData : undefined;
  const params = match.params;

  let element: React.ReactNode;
  if (error !== undefined) {
    const Boundary = mod.ErrorBoundary ?? DefaultErrorBoundary;
    element = (
      <RouteErrorContext.Provider value={error}>
        <Boundary error={error} params={params} loaderData={loaderData} actionData={actionData} />
      </RouteErrorContext.Provider>
    );
  } else if (ctx.hydrating?.has(id)) {
    // clientLoader の結果を待つ間（サーバーの HTML とハイドレーション直後）
    const Fallback = mod.HydrateFallback;
    element = Fallback ? <Fallback params={params} loaderData={loaderData} actionData={actionData} /> : null;
  } else {
    const Component = mod.default;
    element = Component ? <Component params={params} loaderData={loaderData} actionData={actionData} matches={uiMatches(ctx)} /> : <Outlet />;
    if (mod.ErrorBoundary) {
      element = (
        <RenderErrorBoundary location={state.location} Boundary={mod.ErrorBoundary} params={params} loaderData={loaderData} actionData={actionData}>
          {element}
        </RenderErrorBoundary>
      );
    }
  }
  return <RouteIndexContext.Provider value={index}>{element}</RouteIndexContext.Provider>;
}

/**
 * ブラウザでの描画中エラーを、そのルートの ErrorBoundary で受け止める。
 * key で作り直すと配下のレイアウトの状態まで消えるので、場所が変わったときにエラーだけを消す（React Router と同じ）
 */
class RenderErrorBoundary extends React.Component<
  { Boundary: React.ComponentType<any>; children: React.ReactNode; location: Location; params: unknown; loaderData: unknown; actionData: unknown },
  { error: unknown; location: Location }
> {
  state = { error: undefined as unknown, location: this.props.location };
  static getDerivedStateFromError(error: unknown) {
    return { error };
  }
  static getDerivedStateFromProps(props: { location: Location }, state: { error: unknown; location: Location }) {
    if (props.location.key !== state.location.key) return { error: undefined, location: props.location };
    return null;
  }
  render() {
    const { Boundary, params, loaderData, actionData } = this.props;
    if (this.state.error === undefined) return this.props.children;
    return (
      <RouteErrorContext.Provider value={this.state.error}>
        <Boundary error={this.state.error} params={params} loaderData={loaderData} actionData={actionData} />
      </RouteErrorContext.Provider>
    );
  }
}

function DefaultErrorBoundary({ error }: { error: unknown; [key: string]: unknown }) {
  if (isRouteErrorResponse(error)) {
    return (
      <main style={{ fontFamily: "system-ui", padding: 32 }}>
        <h1>
          {error.status} {error.statusText}
        </h1>
        {error.data ? <p>{String(error.data)}</p> : null}
      </main>
    );
  }
  const e = error as Error;
  return (
    <main style={{ fontFamily: "system-ui", padding: 32 }}>
      <h1>アプリケーションエラー</h1>
      <pre style={{ whiteSpace: "pre-wrap" }}>{e?.stack ?? String(error)}</pre>
    </main>
  );
}

/** 子ルートを描画する。context は子ルートの useOutletContext() で読める */
export function Outlet({ context }: { context?: unknown } = {}) {
  const index = useRouteIndex();
  return (
    <OutletContext.Provider value={context}>
      <RouteAt index={index + 1} />
    </OutletContext.Provider>
  );
}

export function useOutletContext<T = unknown>(): T {
  return React.useContext(OutletContext) as T;
}

export function useOutlet(context?: unknown): React.ReactElement | null {
  const ctx = useRouter();
  const index = useRouteIndex();
  if (!ctx.state.matches[index + 1]) return null;
  return <Outlet context={context} />;
}

// ---------- フック ----------

type Fn = (...args: any[]) => any;
type Unwrap<T> = T extends { readonly __moadaData: true; data: infer D } ? D : T extends Response ? never : T;
type DataOf<T> = T extends Fn ? Unwrap<Awaited<ReturnType<T>>> : T;

export function useLoaderData<T = any>(): DataOf<T> {
  const { state } = useRouter();
  const match = useCurrentMatch();
  return state.loaderData[match.routeId] as any;
}

export function useActionData<T = any>(): DataOf<T> | undefined {
  const { state } = useRouter();
  const match = useCurrentMatch();
  return (state.actionRouteId === match?.routeId ? state.actionData : undefined) as any;
}

export function useRouteLoaderData<T = any>(routeId: string): DataOf<T> | undefined {
  return useRouter().state.loaderData[routeId] as any;
}

export function useParams<T extends Record<string, string | undefined> = Record<string, string | undefined>>(): T {
  const { matches } = useRouter().state;
  return (matches[matches.length - 1]?.params ?? {}) as T;
}

export function useLocation(): Location {
  return useRouter().state.location;
}

export function useNavigationType(): NavigationType {
  return useRouter().navigationType;
}

export function useMatches(): UIMatch[] {
  return uiMatches(useRouter());
}

export function useMatch(pattern: string | PathPattern) {
  const { pathname } = useLocation();
  const key = typeof pattern === "string" ? pattern : JSON.stringify(pattern);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return React.useMemo(() => matchPath(pattern, pathname), [pathname, key]);
}

export function useNavigation(): Navigation {
  return useRouter().navigation;
}

export function useRouteError(): unknown {
  return React.useContext(RouteErrorContext);
}

export function useNavigate() {
  const { router } = useRouter();
  const resolve = useResolver();
  return React.useCallback(
    (to: string | number | Partial<Path>, opts: NavigateOptions = {}) => {
      if (typeof to === "number") return router.navigate(to);
      return router.navigate(createPath(resolve(to, opts.relative)), opts);
    },
    [router, resolve],
  ) as {
    (to: string | Partial<Path>, opts?: NavigateOptions): Promise<void>;
    (delta: number): Promise<void>;
  };
}

export function useHref(to: string | Partial<Path>, { relative }: { relative?: "route" | "path" } = {}) {
  return createPath(useResolver()(to, relative));
}

export function useResolvedPath(to: string | Partial<Path>, { relative }: { relative?: "route" | "path" } = {}): Path {
  const resolve = useResolver();
  const key = typeof to === "string" ? to : JSON.stringify(to);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return React.useMemo(() => resolve(to, relative), [resolve, key, relative]);
}

/** <Form> の既定の送信先と同じ URL を返す */
export function useFormAction(action?: string, { relative }: { relative?: "route" | "path" } = {}): string {
  const ctx = useRouter();
  const match = useCurrentMatch();
  const resolve = useResolver();
  const route = ctx.routes.find((r) => r.id === match?.routeId);
  const path = resolve(action ?? ".", relative);
  if (action == null) {
    // 現在の検索パラメータを引き継ぐ（index は付け直す）
    const sp = new URLSearchParams(ctx.state.location.search);
    sp.delete("index");
    const s = sp.toString();
    path.search = s ? "?" + s : "";
  }
  if ((action == null || action === ".") && route?.index) {
    path.search = path.search ? path.search.replace(/^\?/, "?index&") : "?index";
  }
  return createPath(path);
}

/** フォーム要素を渡されたときは、その action 属性を使う */
function formActionFor(target: SubmitTarget): string | null {
  if (typeof HTMLFormElement === "undefined") return null;
  const isButton = target instanceof HTMLButtonElement || target instanceof HTMLInputElement;
  const form = target instanceof HTMLFormElement ? target : isButton ? (target as HTMLButtonElement).form : null;
  const attr = (isButton ? (target as HTMLElement).getAttribute("formaction") : null) ?? form?.getAttribute("action");
  if (!attr) return null;
  const url = new URL(attr, window.location.href);
  return url.pathname + url.search;
}

export function useSubmit() {
  const { router } = useRouter();
  const index = useRouteIndex();
  const formAction = useFormAction();
  const resolve = useResolver();
  return React.useCallback(
    (target: SubmitTarget, opts: SubmitOptions = {}) => {
      const action = opts.action != null ? createPath(resolve(opts.action, opts.relative)) : formActionFor(target) ?? formAction;
      const options = { ...opts, action };
      if (opts.navigate === false) return router.fetcherSubmit(opts.fetcherKey ?? randomKey(), target, options, index);
      return router.submit(target, options, index);
    },
    [router, index, formAction, resolve],
  );
}

export type URLSearchParamsInit = string | URLSearchParams | Record<string, string | string[]> | [string, string][];
type SetSearchParams = (next: URLSearchParamsInit | ((prev: URLSearchParams) => URLSearchParamsInit), opts?: NavigateOptions) => Promise<void>;

export function createSearchParams(init: URLSearchParamsInit = ""): URLSearchParams {
  if (typeof init === "string" || init instanceof URLSearchParams || Array.isArray(init)) return new URLSearchParams(init as any);
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(init)) for (const x of Array.isArray(v) ? v : [v]) sp.append(k, x);
  return sp;
}

export function useSearchParams(defaultInit?: URLSearchParamsInit): [URLSearchParams, SetSearchParams] {
  const { search, pathname } = useLocation();
  const { router } = useRouter();
  const defaultsKey = defaultInit ? createSearchParams(defaultInit).toString() : "";
  const params = React.useMemo(() => {
    const sp = new URLSearchParams(search);
    if (defaultsKey) {
      for (const [k, v] of new URLSearchParams(defaultsKey)) if (!sp.has(k)) sp.append(k, v);
    }
    return sp;
  }, [search, defaultsKey]);
  const set = React.useCallback<SetSearchParams>(
    (next, opts) => {
      const value = createSearchParams(typeof next === "function" ? next(new URLSearchParams(params)) : next).toString();
      return router.navigate(pathname + (value ? "?" + value : ""), opts);
    },
    [router, pathname, params],
  );
  return [params, set];
}

export function useRevalidator() {
  const { router, revalidation } = useRouter();
  return React.useMemo(() => ({ revalidate: () => router.revalidate(), state: revalidation }), [router, revalidation]);
}

export function useFetchers(): (Fetcher & { key: string })[] {
  const { fetchers } = useRouter();
  return [...fetchers].filter(([, f]) => f.state !== "idle").map(([key, f]) => ({ ...f, key }));
}

export type FetcherWithComponents<T> = Fetcher<DataOf<T>> & {
  key: string;
  load: (href: string) => Promise<void>;
  submit: (target: SubmitTarget, opts?: Omit<SubmitOptions, "navigate" | "fetcherKey">) => Promise<void>;
  Form: (props: Omit<FormProps, "navigate" | "fetcherKey">) => React.ReactElement;
};

export function useFetcher<T = any>({ key }: { key?: string } = {}): FetcherWithComponents<T> {
  const { router, fetchers } = useRouter();
  const index = useRouteIndex();
  const generated = React.useId();
  const fetcherKey = key ?? generated;
  const resolve = useResolver();
  const formAction = useFormAction();
  const fetcher = fetchers.get(fetcherKey) ?? IDLE_FETCHER;

  React.useEffect(() => {
    // 名前のない fetcher は、使っていたコンポーネントが消えたら片付ける
    if (key === undefined) return () => router.fetcherDelete(fetcherKey);
  }, [router, fetcherKey, key]);

  const load = React.useCallback((href: string) => router.fetcherLoad(fetcherKey, createPath(resolve(href)), index), [router, fetcherKey, resolve, index]);
  const submit = React.useCallback(
    (target: SubmitTarget, opts: SubmitOptions = {}) => {
      const action = opts.action != null ? createPath(resolve(opts.action, opts.relative)) : formActionFor(target) ?? formAction;
      return router.fetcherSubmit(fetcherKey, target, { ...opts, action }, index);
    },
    [router, fetcherKey, resolve, formAction, index],
  );
  const FetcherForm = React.useMemo(() => (props: FormProps) => <Form {...props} navigate={false} fetcherKey={fetcherKey} />, [fetcherKey]);
  return { ...(fetcher as Fetcher<DataOf<T>>), key: fetcherKey, load, submit, Form: FetcherForm };
}

/** クライアント遷移を止める（戻る・進むも含む）。ページを離れる操作は useBeforeUnload を使う */
export function useBlocker(shouldBlock: BlockerFunction | boolean): Blocker {
  const { router, blockers } = useRouter();
  const key = React.useId();
  React.useEffect(() => {
    router.getBlocker(key, shouldBlock);
  }, [router, key, shouldBlock]);
  React.useEffect(() => () => router.deleteBlocker(key), [router, key]);
  return blockers.get(key) ?? UNBLOCKED;
}

export function useBeforeUnload(callback: (e: BeforeUnloadEvent) => void, opts?: { capture?: boolean }) {
  const ref = React.useRef(callback);
  ref.current = callback;
  const capture = opts?.capture;
  React.useEffect(() => {
    const fn = (e: BeforeUnloadEvent) => ref.current(e);
    window.addEventListener("beforeunload", fn, { capture });
    return () => window.removeEventListener("beforeunload", fn, { capture });
  }, [capture]);
}

// ---------- ナビゲーション ----------

type PrefetchBehavior = "none" | "intent" | "render" | "viewport";

export type LinkProps = Omit<React.AnchorHTMLAttributes<HTMLAnchorElement>, "href"> & {
  to: string | Partial<Path>;
  replace?: boolean;
  state?: unknown;
  preventScrollReset?: boolean;
  relative?: "route" | "path";
  reloadDocument?: boolean;
  prefetch?: PrefetchBehavior;
  discover?: "render" | "none";
  viewTransition?: boolean;
  ref?: React.Ref<HTMLAnchorElement>;
};

function isPlainLeftClick(e: React.MouseEvent<HTMLAnchorElement>, target?: string) {
  return e.button === 0 && !e.metaKey && !e.altKey && !e.ctrlKey && !e.shiftKey && (!target || target === "_self");
}

const ABSOLUTE = /^(?:[a-z][a-z\d+\-.]*:|\/\/)/i;

export function Link({
  to,
  replace,
  state,
  preventScrollReset,
  relative,
  reloadDocument,
  prefetch = "none",
  discover: _discover,
  viewTransition,
  onClick,
  onMouseEnter,
  onMouseLeave,
  onFocus,
  onBlur,
  onTouchStart,
  ref,
  ...rest
}: LinkProps) {
  const { router } = useRouter();
  const resolve = useResolver();
  const isExternal = typeof to === "string" && ABSOLUTE.test(to);
  const href = isExternal ? (to as string) : createPath(resolve(to, relative));
  const anchor = React.useRef<HTMLAnchorElement | null>(null);
  const intent = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const canPrefetch = !isExternal && !reloadDocument;

  React.useEffect(() => {
    if (!canPrefetch) return;
    if (prefetch === "render") router.prefetch(href);
    if (prefetch === "viewport" && anchor.current && typeof IntersectionObserver !== "undefined") {
      const io = new IntersectionObserver((entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          router.prefetch(href);
          io.disconnect();
        }
      });
      io.observe(anchor.current);
      return () => io.disconnect();
    }
  }, [prefetch, href, router, canPrefetch]);

  const startIntent = () => {
    if (prefetch === "intent" && canPrefetch) intent.current = setTimeout(() => router.prefetch(href), 100);
  };
  const cancelIntent = () => {
    if (intent.current) clearTimeout(intent.current);
  };
  const setRef = (el: HTMLAnchorElement | null) => {
    anchor.current = el;
    if (typeof ref === "function") ref(el);
    else if (ref) (ref as React.MutableRefObject<HTMLAnchorElement | null>).current = el;
  };

  return (
    <a
      {...rest}
      ref={setRef}
      href={href}
      onMouseEnter={(e) => {
        onMouseEnter?.(e);
        startIntent();
      }}
      onMouseLeave={(e) => {
        onMouseLeave?.(e);
        cancelIntent();
      }}
      onFocus={(e) => {
        onFocus?.(e);
        startIntent();
      }}
      onBlur={(e) => {
        onBlur?.(e);
        cancelIntent();
      }}
      onTouchStart={(e) => {
        onTouchStart?.(e);
        if (prefetch === "intent" && canPrefetch) router.prefetch(href);
      }}
      onClick={(e) => {
        onClick?.(e);
        if (e.defaultPrevented || reloadDocument || !isPlainLeftClick(e, rest.target) || rest.download !== undefined) return;
        if (isExternal) return;
        e.preventDefault();
        // 現在と同じ URL なら履歴を積まない（React Router と同じ）
        const same = window.location.pathname + window.location.search + window.location.hash === href;
        router.navigate(href, { replace: replace ?? same, state, preventScrollReset, viewTransition });
      }}
    />
  );
}

type NavLinkRenderProps = { isActive: boolean; isPending: boolean; isTransitioning: boolean };
export type NavLinkProps = Omit<LinkProps, "className" | "style" | "children"> & {
  className?: string | ((s: NavLinkRenderProps) => string | undefined);
  style?: React.CSSProperties | ((s: NavLinkRenderProps) => React.CSSProperties | undefined);
  children?: React.ReactNode | ((s: NavLinkRenderProps) => React.ReactNode);
  end?: boolean;
  caseSensitive?: boolean;
};

export function NavLink({ className, style, children, end, caseSensitive, to, relative, ...rest }: NavLinkProps) {
  const { state, navigation } = useRouter();
  const path = useResolvedPath(to, { relative }).pathname;
  const norm = (p: string) => {
    const s = p.replace(/\/+$/, "") || "/";
    return caseSensitive ? s : s.toLowerCase();
  };
  const target = norm(path);
  const matchesPath = (p: string) => {
    const cur = norm(p);
    return end || target === "/" ? cur === target : cur === target || cur.startsWith(target + "/");
  };
  const isActive = matchesPath(state.location.pathname);
  const isPending = navigation.state !== "idle" && matchesPath(navigation.location.pathname);
  const renderProps = { isActive, isPending, isTransitioning: false };
  const cls =
    typeof className === "function"
      ? className(renderProps)
      : [className, isActive ? "active" : null, isPending ? "pending" : null].filter(Boolean).join(" ") || undefined;
  return (
    <Link
      {...rest}
      to={to}
      relative={relative}
      className={cls}
      style={typeof style === "function" ? style(renderProps) : style}
      aria-current={isActive ? "page" : undefined}
    >
      {typeof children === "function" ? children(renderProps) : children}
    </Link>
  );
}

export type FormProps = Omit<React.FormHTMLAttributes<HTMLFormElement>, "method" | "action" | "encType"> & {
  action?: string;
  method?: FormMethod;
  encType?: FormEncType;
  replace?: boolean;
  state?: unknown;
  preventScrollReset?: boolean;
  relative?: "route" | "path";
  reloadDocument?: boolean;
  /** false なら URL を変えずに送信する（fetcher と同じ） */
  navigate?: boolean;
  fetcherKey?: string;
  viewTransition?: boolean;
  discover?: "render" | "none";
  ref?: React.Ref<HTMLFormElement>;
};

export function Form({
  method = "get",
  action,
  encType,
  onSubmit,
  replace,
  state,
  preventScrollReset,
  relative,
  reloadDocument,
  navigate,
  fetcherKey,
  viewTransition,
  discover: _discover,
  ...rest
}: FormProps) {
  const submit = useSubmit();
  const target = useFormAction(action, { relative });
  const htmlMethod = method.toLowerCase() === "get" ? "get" : "post";
  return (
    <form
      {...rest}
      method={htmlMethod}
      action={target}
      encType={encType === "application/json" || encType === "text/plain" ? undefined : encType}
      onSubmit={(e) => {
        onSubmit?.(e);
        if (e.defaultPrevented || reloadDocument) return;
        e.preventDefault();
        const submitter = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | HTMLInputElement | null;
        const submitMethod = (submitter?.getAttribute("formmethod") as FormMethod | null) ?? method;
        submit(submitter ?? e.currentTarget, {
          method: submitMethod,
          action: submitter?.getAttribute("formaction") ?? target,
          encType,
          replace,
          state,
          preventScrollReset,
          navigate,
          fetcherKey,
          viewTransition,
        });
      }}
    />
  );
}

/** 描画されたら遷移する。サーバーでは何もしない */
export function Navigate({ to, replace, state, relative }: { to: string | Partial<Path>; replace?: boolean; state?: unknown; relative?: "route" | "path" }) {
  const navigate = useNavigate();
  const key = typeof to === "string" ? to : JSON.stringify(to);
  React.useEffect(() => {
    navigate(to, { replace, state, relative });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return null;
}

// ---------- <head> と <script> ----------

export function Meta() {
  const ctx = useRouter();
  const { state, modules } = ctx;
  const matches = uiMatches(ctx);
  // 各ルートの meta を外側から順に求める。meta のないルートは親の結果を引き継ぐ
  const withMeta: (UIMatch & { meta: MetaDescriptor[] })[] = [];
  let current: MetaDescriptor[] = [];
  state.matches.forEach((m, i) => {
    const meta = modules[m.routeId]?.meta;
    if (meta) {
      current =
        meta({
          data: state.loaderData[m.routeId],
          loaderData: state.loaderData[m.routeId],
          params: m.params,
          location: state.location,
          matches: withMeta,
          error: state.errors?.[m.routeId],
        }) ?? current;
    }
    withMeta.push({ ...matches[i], meta: current });
  });
  return (
    <>
      {current.map((d, i) => {
        const desc = d as Record<string, any>;
        if ("title" in desc) return <title key={i}>{String(desc.title)}</title>;
        if ("charSet" in desc) return <meta key={i} charSet={desc.charSet} />;
        if ("script:ld+json" in desc) {
          const json = escapeScript(JSON.stringify(desc["script:ld+json"]));
          return <script key={i} type="application/ld+json" dangerouslySetInnerHTML={{ __html: json }} />;
        }
        if ("tagName" in desc) {
          const { tagName, ...attrs } = desc;
          return tagName === "link" ? <link key={i} {...attrs} /> : <meta key={i} {...attrs} />;
        }
        return <meta key={i} {...desc} />;
      })}
    </>
  );
}

export function Links() {
  const { state, modules, css } = useRouter();
  const links = state.matches.flatMap((m) => modules[m.routeId]?.links?.() ?? []);
  return (
    <>
      {css.map((href) => (
        <link key={href} rel="stylesheet" href={href} precedence="default" />
      ))}
      {links.map((l, i) => (
        <link key={i} {...l} />
      ))}
    </>
  );
}

/** 指定したページのデータを先読みする（React Router の <PrefetchPageLinks>） */
export function PrefetchPageLinks({ page }: { page: string }) {
  const { router } = useRouter();
  React.useEffect(() => router.prefetch(page), [router, page]);
  return null;
}

export function Scripts(_props: { nonce?: string } = {}) {
  const { state, stateScript } = useRouter();
  return (
    <>
      <script id="__moada_state" type="application/json" suppressHydrationWarning dangerouslySetInnerHTML={{ __html: stateScript }} />
      <script type="module" src={state.entry} async />
    </>
  );
}

/** `<script>` に埋め込める JSON に変換する */
export function serializeState(state: RouterState) {
  return escapeScript(JSON.stringify(state));
}

export function escapeScript(json: string) {
  return json.replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
}

const SCROLL_KEY = "moada-scroll-positions";

/**
 * 戻る・進む・再読み込みのときにスクロール位置を戻す。
 * 新しいページへの遷移では、ルーターが先頭（またはハッシュの要素）へ移動する
 */
export function ScrollRestoration({
  getKey,
  storageKey = SCROLL_KEY,
}: {
  getKey?: (location: Location, matches: UIMatch[]) => string;
  storageKey?: string;
  nonce?: string;
}) {
  const ctx = useRouter();
  const { location } = ctx.state;
  const key = getKey ? getKey(location, uiMatches(ctx)) : location.key;
  const keyRef = React.useRef(key);
  keyRef.current = key;

  React.useEffect(() => {
    window.history.scrollRestoration = "manual";
    const save = () => {
      const positions = readPositions(storageKey);
      positions[keyRef.current] = window.scrollY;
      try {
        sessionStorage.setItem(storageKey, JSON.stringify(positions));
      } catch {
        // 容量オーバーなどは無視する
      }
    };
    window.addEventListener("pagehide", save);
    // ルーターが遷移の直前に呼ぶ
    (window as any).__moadaSaveScroll = save;
    return () => {
      window.removeEventListener("pagehide", save);
      (window as any).__moadaSaveScroll = undefined;
      window.history.scrollRestoration = "auto";
    };
  }, [storageKey]);

  const first = React.useRef(true);
  React.useLayoutEffect(() => {
    const isFirst = first.current;
    first.current = false;
    if (ctx.navigationType !== "POP") return;
    // 開いた直後は、再読み込みと戻る・進むのときだけ位置を戻す
    if (isFirst) {
      const nav = performance.getEntriesByType?.("navigation")[0] as PerformanceNavigationTiming | undefined;
      if (nav && nav.type !== "reload" && nav.type !== "back_forward") return;
    }
    const y = readPositions(storageKey)[key];
    if (typeof y === "number") window.scrollTo(0, y);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return null;
}

function readPositions(storageKey: string): Record<string, number> {
  try {
    return JSON.parse(sessionStorage.getItem(storageKey) ?? "{}");
  } catch {
    return {};
  }
}

export function randomKey() {
  return Math.random().toString(36).slice(2, 10);
}

// ---------- 遅延データ ----------

export function isThenable(v: unknown): v is PromiseLike<unknown> {
  return !!v && (typeof v === "object" || typeof v === "function") && typeof (v as any).then === "function";
}

/** React の use() が同期的に値を読めるよう、Promise に status / value / reason を付ける */
export function trackPromise<T>(p: PromiseLike<T>): Promise<T> {
  const t = p as any;
  if (t.status) return t;
  t.status = "pending";
  Promise.resolve(p).then(
    (v) => {
      t.status = "fulfilled";
      t.value = v;
    },
    (e) => {
      t.status = "rejected";
      t.reason = e;
    },
  );
  return t;
}

/** ブラウザ側：id に対応する Promise を作り、サーバーから結果が届いたら決着させる */
export class DeferredRegistry {
  private entries = new Map<string, { promise: Promise<unknown>; resolve: (v: unknown) => void; reject: (e: unknown) => void }>();

  get = (id: string): Promise<unknown> => {
    let e = this.entries.get(id);
    if (!e) {
      let resolve!: (v: unknown) => void;
      let reject!: (e: unknown) => void;
      const promise = new Promise((res, rej) => ((resolve = res), (reject = rej)));
      (promise as any).status = "pending";
      // 使われずに reject された場合の未処理エラーを防ぐ
      promise.catch(() => {});
      e = { promise, resolve, reject };
      this.entries.set(id, e);
    }
    return e.promise;
  };

  /** 結果（エンコード済み）を受け取る。値の中の Promise も同じ registry で受け取る */
  settle(id: string, ok: boolean, value: unknown) {
    const p = this.get(id) as any;
    const e = this.entries.get(id)!;
    const v = decode(value, this.get);
    // 決着済みの印を先に付けておくと、use() が描画を止めずに読める
    if (ok) {
      p.status = "fulfilled";
      p.value = v;
      e.resolve(v);
    } else {
      p.status = "rejected";
      p.reason = v;
      e.reject(v);
    }
  }

  /** 結果が届かないまま通信が終わったものを reject する */
  rejectPending(reason: string) {
    for (const [id, e] of this.entries) {
      if ((e.promise as any).status === "pending") this.settle(id, false, { $t: "E", v: { name: "Error", message: reason } });
    }
  }
}

// ---------- <Await> ----------

const AwaitContext = React.createContext<{ value?: unknown; error?: unknown }>({});

type AwaitProps<T> = {
  resolve: T;
  children: React.ReactNode | ((value: Awaited<T>) => React.ReactNode);
  errorElement?: React.ReactNode;
};

/** loader が返した Promise の結果を描画する。<Suspense> の中で使う */
export function Await<T>({ resolve, children, errorElement }: AwaitProps<T>) {
  return (
    <AwaitErrorBoundary errorElement={errorElement}>
      <ResolveAwait resolve={resolve}>{children as any}</ResolveAwait>
    </AwaitErrorBoundary>
  );
}

function ResolveAwait({ resolve, children }: { resolve: unknown; children: React.ReactNode | ((v: unknown) => React.ReactNode) }) {
  const value = isThenable(resolve) ? React.use(trackPromise(resolve)) : resolve;
  return <AwaitContext.Provider value={{ value }}>{typeof children === "function" ? children(value) : children}</AwaitContext.Provider>;
}

class AwaitErrorBoundary extends React.Component<{ errorElement?: React.ReactNode; children: React.ReactNode }, { error: unknown }> {
  state = { error: undefined as unknown };
  static getDerivedStateFromError(error: unknown) {
    return { error };
  }
  render() {
    if (this.state.error === undefined) return this.props.children;
    // errorElement がなければ、ルートの ErrorBoundary に任せる
    if (this.props.errorElement === undefined) throw this.state.error;
    return <AwaitContext.Provider value={{ error: this.state.error }}>{this.props.errorElement}</AwaitContext.Provider>;
  }
}

export function useAsyncValue<T = unknown>(): T {
  return React.useContext(AwaitContext).value as T;
}

export function useAsyncError(): unknown {
  return React.useContext(AwaitContext).error;
}
