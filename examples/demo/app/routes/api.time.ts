// リソースルート：default エクスポートがないので、loader の Response がそのまま返る
export async function loader() {
  return Response.json({ now: new Date().toISOString() });
}
