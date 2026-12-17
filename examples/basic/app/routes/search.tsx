import { useFetcher, useRevalidator, useSearchParams } from "moada-router";
import { listUsers } from "../db";
import type { Route } from "./+types/search";

let loads = 0;

export async function loader({ request }: Route.LoaderArgs) {
  const q = new URL(request.url).searchParams.get("q") ?? "";
  return { q, users: await listUsers(q), loads: ++loads };
}

export default function Search({ loaderData }: Route.ComponentProps) {
  const [params, setParams] = useSearchParams();
  const time = useFetcher<{ now: string }>();
  const revalidator = useRevalidator();
  return (
    <main>
      <h1>検索</h1>
      <input
        id="q"
        defaultValue={params.get("q") ?? ""}
        onChange={(e) => setParams(e.target.value ? { q: e.target.value } : {}, { replace: true })}
      />
      <ul id="results">
        {loaderData.users.map((u) => (
          <li key={u.id}>{u.name}</li>
        ))}
      </ul>
      <p>
        loader <span id="search-loads">{loaderData.loads}</span> 回目{" "}
        <button id="revalidate" onClick={() => revalidator.revalidate()}>
          再読み込み（{revalidator.state}）
        </button>
      </p>
      <p>
        <button id="load-time" onClick={() => time.load("/api/time")}>
          fetcher.load("/api/time")
        </button>{" "}
        <span id="time">{time.state === "loading" ? "読み込み中…" : time.data?.now ?? "-"}</span>
      </p>
    </main>
  );
}
