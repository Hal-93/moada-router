// bench/quick.sh の結果（Apple M5 Pro、同時接続 64、ストリーミング SSR）
export const BENCH = [
  { name: "ワーカー 1 個", workers: 1, rps: 28422, p50: 2.2, p99: 3.03, rpsIndex: 39917 },
  { name: "ワーカー 5 個", workers: 5, rps: 50831, p50: 1.23, p99: 2.08, rpsIndex: 52254 },
];
