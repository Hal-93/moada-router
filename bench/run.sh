#!/usr/bin/env bash
# React Router v7 と MoadaRouter に同じアプリを載せ、oha で SSR のスループットを比べる。
#   使い方: bench/run.sh [秒数] [同時接続数] [パス]
set -euo pipefail
cd "$(dirname "$0")/.."
DURATION=${1:-10}
CONC=${2:-64}
ROUTE=${3:-/users/1}
OHA=${OHA:-$(command -v oha || echo ~/.cargo/bin/oha)}
CORES=$(sysctl -n hw.ncpu 2>/dev/null || nproc)
PCORES=$(sysctl -n hw.perflevel0.physicalcpu 2>/dev/null || echo "$CORES")

# 2 つのアプリは同じ内容（bench/rr7/app と bench/moada-app/app）
./target/release/moada build bench/moada-app >/dev/null
(cd bench/rr7 && npm run build >/dev/null 2>&1)

pids=()
cleanup() { for p in "${pids[@]:-}"; do kill "$p" 2>/dev/null || true; done; }
trap cleanup EXIT

wait_for() { for _ in $(seq 1 100); do curl -sf -o /dev/null "$1" && return 0; sleep 0.1; done; echo "起動しません: $1" >&2; exit 1; }

run() { # 名前 URL
  "$OHA" --no-tui -z 2s -c "$CONC" "$2" >/dev/null # ウォームアップ
  local out rps p50 p99
  out=$("$OHA" --no-tui --output-format json -z "${DURATION}s" -c "$CONC" "$2")
  # 200 以外の応答や接続エラーが混ざっていたら結果を信用しない
  echo "$out" | node -e 'const j=JSON.parse(require("fs").readFileSync(0));const codes=Object.keys(j.statusCodeDistribution);const errs=Object.entries(j.errorDistribution).filter(([k])=>!k.includes("deadline"));if(codes.some(c=>c!=="200")||errs.length){console.error("'"$1"': 不正な応答", j.statusCodeDistribution, Object.fromEntries(errs));process.exit(1)}'
  rps=$(echo "$out" | node -e 'const j=JSON.parse(require("fs").readFileSync(0));console.log(j.summary.requestsPerSec.toFixed(0))')
  p50=$(echo "$out" | node -e 'const j=JSON.parse(require("fs").readFileSync(0));console.log((j.latencyPercentiles.p50*1000).toFixed(2))')
  p99=$(echo "$out" | node -e 'const j=JSON.parse(require("fs").readFileSync(0));console.log((j.latencyPercentiles.p99*1000).toFixed(2))')
  printf "| %-28s | %10s | %9s ms | %9s ms |\n" "$1" "$rps" "$p50" "$p99"
}

(cd bench/rr7 && PORT=3100 NODE_ENV=production npx react-router-serve ./build/server/index.js >/dev/null 2>&1) &
pids+=($!)
./target/release/moada start bench/moada-app --port 3201 --workers 1 >/dev/null &
pids+=($!)
./target/release/moada start bench/moada-app --port 3202 >/dev/null &  # 既定のワーカー数
pids+=($!)
wait_for "http://127.0.0.1:3100$ROUTE"
wait_for "http://127.0.0.1:3201$ROUTE"
wait_for "http://127.0.0.1:3202$ROUTE"

echo "GET $ROUTE  ${DURATION}s / 同時接続 $CONC / $(sysctl -n machdep.cpu.brand_string 2>/dev/null) ${CORES} コア"
echo
echo "| サーバー                     |   req/s    |    p50       |    p99       |"
echo "| ---------------------------- | ---------- | ------------ | ------------ |"
run "React Router v7 (Node)" "http://127.0.0.1:3100$ROUTE"
run "MoadaRouter (ワーカー 1)" "http://127.0.0.1:3201$ROUTE"
run "MoadaRouter (ワーカー $PCORES)" "http://127.0.0.1:3202$ROUTE"
