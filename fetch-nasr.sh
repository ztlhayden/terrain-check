#!/usr/bin/env bash
# Puts the current FAA NASR airport zip, unchanged, and a manifest into the folder given.
# If the FAA cannot be reached, reuses what the live site already has.
set -euo pipefail
out=$1
live=${LIVE_URL:-https://ztlhayden.github.io/terrain-check}
mkdir -p "$out"

# 28-day cycles, counted from one known effective date. They take effect at 0901Z.
epoch=$(date -u -d '2026-11-26 09:01' +%s)
now=$(date -u +%s)
start=$((epoch + (now - epoch) / (28 * 86400) * 28 * 86400))
cycle=$(date -u -d "@$start" +%Y/%m/%d)
file=$(LC_ALL=C date -u -d "@$start" +%d_%b_%Y)_APT_CSV.zip
url=https://nfdc.faa.gov/webContent/28DaySub/extra/$file

if curl -fsS --retry 4 --retry-delay 20 -m 180 -o "$out/$file" "$url" &&
  unzip -tq "$out/$file" &&
  unzip -p "$out/$file" APT_BASE.csv | sed -n 2p | grep -q "\"$cycle\""; then
  sha=$(sha256sum "$out/$file" | cut -d' ' -f1)
  printf '{"cycle":"%s","file":"%s","sha256":"%s","source":"%s","fetched":"%s"}\n' \
    "$cycle" "$file" "$sha" "$url" "$(date -u +%Y-%m-%dT%H:%MZ)" >"$out/manifest.json"
else
  echo "::warning::could not get $url; keeping the cycle already on the site"
  rm -f "$out/$file"
  curl -fsS --retry 3 -m 60 -o "$out/manifest.json" "$live/data/manifest.json"
  old=$(sed -n 's/.*"file":"\([A-Za-z0-9_]*\.zip\)".*/\1/p' "$out/manifest.json")
  curl -fsS --retry 3 -m 180 -o "$out/$old" "$live/data/$old"
  echo "$(sed -n 's/.*"sha256":"\([0-9a-f]*\)".*/\1/p' "$out/manifest.json")  $out/$old" | sha256sum -c
fi
cat "$out/manifest.json"
