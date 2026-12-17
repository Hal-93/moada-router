import { Suspense } from "react";
import { Await, useAsyncError, useLoaderData } from "moada-router";

export const meta = () => [{ title: "ストリーミング | MoadaRouter" }];

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function loader({ request }: { request: Request }) {
  // fetch はサーバー側（Rust の reqwest）で実行される。ここでは自分のリソースルートを呼ぶ
  const res = await fetch(new URL("/api/time", request.url));
  const { now } = (await res.json()) as { now: string };

  // await しない Promise は、HTML を先に返したあとで届く
  const slow = sleep(1500).then(() => ({ message: "1.5 秒後に届いたデータ" }));
  const failing = sleep(800).then(() => {
    throw new Error("わざと失敗させた遅延データ");
  });
  return { now, slow, failing };
}

export default function Stream() {
  const { now, slow, failing } = useLoaderData<typeof loader>();
  return (
    <main>
      <h1>ストリーミング</h1>
      <p id="now">fetch で取得した時刻: {now}</p>
      <Suspense fallback={<p id="slow">読み込み中…</p>}>
        <Await resolve={slow}>{(v) => <p id="slow">{v.message}</p>}</Await>
      </Suspense>
      <Suspense fallback={<p id="failing">読み込み中…</p>}>
        <Await resolve={failing} errorElement={<FailedMessage />}>
          {() => <p id="failing">ここには来ない</p>}
        </Await>
      </Suspense>
    </main>
  );
}

function FailedMessage() {
  const error = useAsyncError() as Error;
  return <p id="failing">失敗: {error.message}</p>;
}
