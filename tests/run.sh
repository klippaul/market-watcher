#!/usr/bin/env bash
# Runs the browser tests. Needs Python 3, Node, and Playwright with Chromium.
# Starts two local servers (one plain, one pointed at a mock Yahoo feed), runs the tests, then stops them.
set -u
cd "$(dirname "$0")/.."
mkdir -p tests/shots
python3 server.py --no-open --stay --port 8787 >/dev/null 2>&1 & A=$!
TICKER_UPSTREAM=http://127.0.0.1:9911/spark TICKER_NEWS_UPSTREAM=http://127.0.0.1:9911 python3 server.py --no-open --stay --port 8788 >/dev/null 2>&1 & B=$!
trap 'kill $A $B 2>/dev/null' EXIT
# Wait until both servers answer, so a slow machine does not open the browser before they are up.
for port in 8787 8788; do
  for _ in $(seq 40); do
    python3 -c "import sys, urllib.request; sys.exit(0 if b'ticker-app' in urllib.request.urlopen('http://127.0.0.1:%s/api/ping' % sys.argv[1], timeout=2).read() else 1)" "$port" 2>/dev/null && continue 2
    sleep 0.25
  done
  echo "The test server on port $port did not start. Is something else using that port?" >&2
  exit 1
done
node tests/test_app.js
