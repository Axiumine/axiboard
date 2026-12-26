#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-only
# Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
# What a Mac release must be before its files go in the draft release (release.yml, on the Mac that built them):
#
#   scripts/check-mac-release.sh <folder>      the folder electron-builder wrote to (dist, or companion/dist/desktop)
#
# Every app in it (mac*/*.app), and the app inside every zip, must be signed with the Developer ID of Axiboard's team
# (TEAM in scripts/sign-mac.mjs) with the hardened runtime, accepted by Gatekeeper as notarized, and carry its stapled
# ticket, so that it opens without a question and offline; the programs it carries in Resources/bin too (gh, glab,
# herdr-core), and the one that sees the screen (Contents/Helpers), which must have no entitlement: Axiboard's own app has
# it, Axiboard Remote's has not. Every dmg must be signed, notarized and stapled as well. The app's designated requirement must name the
# team: it is what lets the next release replace the running app. Each problem is an error of GitHub Actions; the exit
# status says whether there was any.
set -o pipefail

folder="${1:?usage: scripts/check-mac-release.sh <folder>}"
here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
team=$(node --input-type=module -e "import { TEAM } from '$here/sign-mac.mjs'; process.stdout.write(TEAM);")
failed=0

problem() {
  echo "::error::$1"
  failed=1
}

# signed_by <path> [dmg]: signed with the team's Developer ID, with a secure timestamp and, but for a dmg, which has none,
# the hardened runtime.
signed_by() {
  local about
  about=$(codesign -dv --verbose=4 "$1" 2>&1)
  case "$about" in *"TeamIdentifier=$team"*) ;; *) problem "$1 is not signed by the team $team" ;; esac
  case "$about" in *"Authority=Developer ID Application:"*) ;; *) problem "$1 is not signed with a Developer ID Application certificate" ;; esac
  case "$about" in *"Timestamp="*) ;; *) problem "$1 has no secure timestamp" ;; esac
  [ "${2:-}" = dmg ] || case "$about" in *"(runtime)"*) ;; *) problem "$1 has no hardened runtime" ;; esac
}

check_app() {
  local app="$1" requirement program
  echo "$app"
  codesign --verify --deep --strict "$app" || problem "$app: codesign --verify --deep --strict fails"
  signed_by "$app"
  requirement=$(codesign -d -r- "$app" 2>&1)
  case "$requirement" in *"subject.OU] = \"$team\""* | *"subject.OU] = $team"*) ;; *) problem "$app: its designated requirement does not name the team $team: $requirement" ;; esac
  spctl -a -vv -t exec "$app" 2>&1 | grep -q "source=Notarized Developer ID" || problem "$app: Gatekeeper does not take it as notarized (spctl -a -vv)"
  xcrun stapler validate "$app" > /dev/null || problem "$app: no stapled notarization ticket (xcrun stapler validate)"
  for program in "$app"/Contents/Resources/bin/*; do
    [ -f "$program" ] && [ -x "$program" ] && signed_by "$program"
  done
  check_screen "$app"
}

# The program that sees the screen (mac/screen): nothing may be loaded into it, so it is signed without entitlements.
check_screen() {
  local app="$1" name program
  name=$(basename "$app" .app)
  program="$app/Contents/Helpers/$name Screen.app"
  if [ ! -d "$program" ]; then
    [ "$name" = "Axiboard Remote" ] || problem "$app has no $name Screen.app"
    return
  fi
  signed_by "$program"
  codesign -d --entitlements - --xml "$program" 2> /dev/null | grep -q "<key>" && problem "$program has entitlements"
}

check_dmg() {
  local dmg="$1"
  echo "$dmg"
  codesign --verify --strict "$dmg" || problem "$dmg: codesign --verify fails"
  signed_by "$dmg" dmg
  spctl -a -vv -t open --context context:primary-signature "$dmg" 2>&1 | grep -q "source=Notarized Developer ID" || problem "$dmg: Gatekeeper does not take it as notarized (spctl -a -vv)"
  xcrun stapler validate "$dmg" > /dev/null || problem "$dmg: no stapled notarization ticket (xcrun stapler validate)"
}

# The zip is what the updater downloads: the app in it must be the stapled one.
check_zip() {
  local zip="$1" temp app inside
  echo "$zip"
  temp=$(mktemp -d "${RUNNER_TEMP:-${TMPDIR:-/tmp}}/zip-check.XXXXXX")
  if ditto -x -k "$zip" "$temp"; then
    inside=("$temp"/*.app)
    [ "${#inside[@]}" -gt 0 ] || problem "$zip holds no app"
    for app in "${inside[@]}"; do
      codesign --verify --deep --strict "$app" || problem "$zip: its app fails codesign --verify --deep --strict"
      signed_by "$app"
      xcrun stapler validate "$app" > /dev/null || problem "$zip: its app has no stapled notarization ticket"
    done
  else
    problem "$zip cannot be unpacked"
  fi
  rm -rf "$temp"
}

shopt -s nullglob
apps=("$folder"/mac*/*.app)
dmgs=("$folder"/*.dmg)
zips=("$folder"/*.zip)
[ "${#apps[@]}" -gt 0 ] || problem "No Mac app in $folder."
[ "${#dmgs[@]}" -gt 0 ] || problem "No dmg in $folder."
[ "${#zips[@]}" -gt 0 ] || problem "No zip in $folder."
for app in "${apps[@]}"; do check_app "$app"; done
for dmg in "${dmgs[@]}"; do check_dmg "$dmg"; done
for zip in "${zips[@]}"; do check_zip "$zip"; done
exit "$failed"
