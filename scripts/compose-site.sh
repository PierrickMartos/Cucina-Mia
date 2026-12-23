#!/usr/bin/env bash
# Makes the archive that GitHub Pages publishes. It holds the whole site: production at the root, and
# the previews of the open pull requests in pr-preview/pr-{number}/.
#
#   compose-site.sh <dist> <archive.tar>
#
# PREVIEW_PR     number of the pull request that <dist> previews. Empty: <dist> is production.
# PREVIOUS_SITE  archive published last. Everything that <dist> does not replace comes from it.
# OPEN_PRS       numbers of the open pull requests, separated by spaces.
set -euo pipefail

dist=$1
archive=$2

site=$(mktemp -d)
trap 'rm -rf "$site"' EXIT
if [ -n "${PREVIOUS_SITE:-}" ]; then tar -xf "$PREVIOUS_SITE" -C "$site"; fi
mkdir -p "$site/pr-preview"

for preview in "$site"/pr-preview/pr-*; do
  if [[ " ${OPEN_PRS:-} " != *" ${preview##*/pr-} "* ]]; then rm -rf "$preview"; fi
done

if [ -n "${PREVIEW_PR:-}" ]; then
  if [ ! -f "$site/index.html" ]; then
    echo "::error::The last published site has no production: run the deploy workflow on main first" >&2
    exit 1
  fi
  rm -rf "$site/pr-preview/pr-$PREVIEW_PR"
  mv "$dist" "$site/pr-preview/pr-$PREVIEW_PR"
  tar -cf "$archive" -C "$site" .
else
  rm -rf "$dist/pr-preview"
  mv "$site/pr-preview" "$dist/pr-preview"
  tar -cf "$archive" -C "$dist" .
fi
