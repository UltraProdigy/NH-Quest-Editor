#!/usr/bin/env bash
# Checks that data.gtnh.app serves an uploaded saved version as the site needs: one of its objects
# and its manifest, each read four times (no Origin, again, then two Origins). Every answer must be
# 200 with Access-Control-Allow-Origin "*" and immutable Cache-Control; all but the first a cache HIT.
#
# Usage: scripts/check-r2.sh <manifest key or URL> [object name]
# Without an object name it picks one of the manifest's at random, likely never read before.

set -euo pipefail
ORIGIN=https://data.gtnh.app/
[ $# -ge 1 ] || { echo "usage: $0 <manifest key or URL> [object name]" >&2; exit 2; }
manifest=$1
case $manifest in http*) ;; *) manifest=$ORIGIN$manifest ;; esac

status=0
headers() { curl -sS -o /dev/null -D - "$@" | tr -d '\r' | tr 'A-Z' 'a-z'; }
field() { sed -n "s/^$1: //p" <<<"$2" | head -1; }

check() {
  local url=$1 type=$2 h s acao cc ct hit
  echo "$url"
  for i in 1 2 3 4; do
    local args=()
    case $i in 3) args=(-H 'Origin: http://localhost:5173') ;; 4) args=(-H 'Origin: https://questbook.gtnh.app') ;; esac
    # A second read can land on another cache server; give it a few tries to be a HIT.
    for try in 1 2 3; do
      h=$(headers ${args[@]+"${args[@]}"} "$url")
      hit=$(field cf-cache-status "$h")
      [ "$i" = 1 ] || [ "$hit" = hit ] && break
      sleep 2
    done
    s=$(head -1 <<<"$h" | awk '{print $2}')
    acao=$(field access-control-allow-origin "$h")
    cc=$(field cache-control "$h")
    ct=$(field content-type "$h")
    local bad=()
    [ "$s" = 200 ] || bad+=("status $s")
    [ "$acao" = '*' ] || bad+=("access-control-allow-origin '$acao'")
    [ "$cc" = 'public, max-age=31536000, immutable' ] || bad+=("cache-control '$cc'")
    [ "$ct" = "$type" ] || bad+=("content-type '$ct', expected '$type'")
    [ "$i" = 1 ] || [ "$hit" = hit ] || bad+=("cf-cache-status '$hit'")
    printf '  %d %-34s %s, cf-cache-status %s%s\n' "$i" "${args[1]:-(no Origin)}" "$s" "${hit:-none}" \
      "$([ ${#bad[@]} = 0 ] && echo ', ok' || echo ", FAIL: ${bad[*]}")"
    [ ${#bad[@]} = 0 ] || status=1
  done
}

object=${2:-$(curl -sSf "$manifest" | node -e '
  let s = ""; process.stdin.on("data", (d) => (s += d)).on("end", () => {
    const o = Object.values(JSON.parse(s).files);
    console.log(o[Math.floor(Math.random() * o.length)]);
  });')}
case $object in
  *.png) type=image/png ;;
  *.json|*.mcmeta) type=application/json ;;
  *.txt|*.lang) type='text/plain; charset=utf-8' ;;
  *) type=application/octet-stream ;;
esac

check "${ORIGIN}versions/o/$object" "$type"
check "$manifest" application/json
if [ $status = 0 ]; then echo "All checks passed."; else echo "Some checks failed: if access-control-allow-origin is missing, the zone rule doesn't reach R2 (see the plan's fallback)."; fi
exit $status
