#!/usr/bin/env bash
# MoadaRouter だけを素早く測る（開発用）。使い方: bench/quick.sh [ワーカー数] [パス] [同時接続数]
set -euo pipefail
cd "$(dirname "$0")/.."
W=${1:-1}; ROUTE=${2:-/users/1}; C=${3:-64}
OHA=${OHA:-$(command -v oha || echo ~/.cargo/bin/oha)}
./target/release/moada build bench/moada-app >/dev/null
./target/release/moada start bench/moada-app --port 3401 --workers "$W" >/dev/null 2>&1 &
PID=$!; trap 'kill $PID 2>/dev/null' EXIT
for _ in $(seq 1 50); do curl -sf -o /dev/null "http://127.0.0.1:3401$ROUTE" && break; sleep 0.1; done
"$OHA" --no-tui -z 2s -c "$C" "http://127.0.0.1:3401$ROUTE" >/dev/null
"$OHA" --no-tui --output-format json -z 5s -c "$C" "http://127.0.0.1:3401$ROUTE" | node -e '
const j=JSON.parse(require("fs").readFileSync(0));
const bad=Object.keys(j.statusCodeDistribution).filter(c=>c!=="200");
console.log(`workers='"$W"' c='"$C"' ${j.summary.requestsPerSec.toFixed(0)} req/s  p50 ${(j.latencyPercentiles.p50*1000).toFixed(2)} ms  p99 ${(j.latencyPercentiles.p99*1000).toFixed(2)} ms${bad.length?"  非200: "+JSON.stringify(j.statusCodeDistribution):""}`)'
