#!/usr/bin/env bash
# Source from IndexNow workflow steps. Inspect public production only.
set -euo pipefail

base='https://www.pilot-desk.com'
key='c731d63e44f2d52fcd122041601cfb22'
scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT
body="$scratch/body"

probe_200() {
  local url=$1 code rc=0
  shift
  code=$(curl -sSL --max-time 15 -o "$body" -w '%{http_code}' "$@" "$url") || rc=$?
  if [[ "$code" == 429 ]]; then
    echo "IndexNow preflight rate-limited at $url; stopping this run." >&2
    return 2
  fi
  [[ "$rc" == 0 && "$code" == 200 ]]
}

probe_key() {
  probe_200 "$base/$key.txt" || return $?
  [[ "$(<"$body")" == "$key" ]]
}

probe_live() {
  probe_key || return $?
  probe_200 "$base/sitemap.xml" || return $?
  grep -q '<urlset' "$body"
}

verify_key() {
  local status i
  for ((i=1;i<=10;i++)); do
    if probe_key; then
      echo 'IndexNow key is live'
      return 0
    else
      status=$?
      if [[ "$status" == 2 ]]; then return 1; fi
    fi
    if ((i<10)); then sleep 15; fi
  done
  echo 'IndexNow key file is not live yet'
  return 1
}
