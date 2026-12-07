#!/usr/bin/env bash
# Build a release zip of the Chrome extension.
# Usage: ./release.sh
set -euo pipefail

cd "$(dirname "$0")"

VERSION=$(sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' manifest.json)
if [ -z "$VERSION" ]; then
  echo "error: could not read version from manifest.json" >&2
  exit 1
fi

OUT="slack-${VERSION}.zip"
rm -f "$OUT"

zip -r "$OUT" manifest.json content.js early-redirect.js icons -x '*.DS_Store'

echo "Created $OUT"
