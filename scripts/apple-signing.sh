#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-only
# Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
# The Apple signing secrets of the release (the macos-signing environment), for the jobs that build for a Mac:
#
#   scripts/apple-signing.sh check   all five are there, or none (a branch run, which builds unsigned): else the job stops
#   scripts/apple-signing.sh key     writes the App Store Connect key in the runner's temporary folder, for notarization
#   scripts/apple-signing.sh clean   removes it (the release runs it last, also when the build failed)
#
# check and key read the secrets from the environment: P12 (the Developer ID certificate with its key, in base64) and
# P12_PASSWORD, API_KEY (the .p8 file, in base64), API_KEY_ID and API_ISSUER; check also REQUIRED=true on a tag, where
# a missing one is an error. The names below are the secrets' own. A complete set puts AXIBOARD_RELEASE_BUILD=1 in the
# environment of the next steps (the bundle reads it: how the app keeps its secrets), and key puts APPLE_API_KEY (the
# path of the key file) there.
set -euo pipefail

github_env="${GITHUB_ENV:-/dev/null}"

check() {
  local names=(APPLE_DEVELOPER_ID_P12_BASE64 APPLE_DEVELOPER_ID_P12_PASSWORD APPLE_API_KEY_P8_BASE64 APPLE_API_KEY_ID APPLE_API_ISSUER_ID)
  local values=("${P12:-}" "${P12_PASSWORD:-}" "${API_KEY:-}" "${API_KEY_ID:-}" "${API_ISSUER:-}")
  local missing=() i
  for i in "${!names[@]}"; do
    [ -n "${values[$i]}" ] || missing+=("${names[$i]}")
  done
  if [ "${#missing[@]}" -eq "${#names[@]}" ] && [ "${REQUIRED:-false}" != true ]; then
    echo "::notice::No Apple signing secrets here: the Mac builds are not signed with the Developer ID, nor notarized."
    return
  fi
  if [ "${#missing[@]}" -gt 0 ]; then
    echo "::error::The macOS builds are signed with the Developer ID and notarized by Apple: add the missing secrets to the macos-signing environment (Settings > Environments): ${missing[*]}. See Code signing in docs/guide.md."
    exit 1
  fi
  local key
  key=$(printf '%s' "$API_KEY" | base64 -d) || key=
  case "$key" in
    "-----BEGIN PRIVATE KEY-----"*) ;;
    *) echo "::error::APPLE_API_KEY_P8_BASE64 is not the base64 of an AuthKey_*.p8 file."; exit 1 ;;
  esac
  printf '%s' "$P12" | base64 -d > /dev/null || { echo "::error::APPLE_DEVELOPER_ID_P12_BASE64 is not base64."; exit 1; }
  echo "AXIBOARD_RELEASE_BUILD=1" >> "$github_env"
}

key() {
  local dir file
  dir=$(mktemp -d "${RUNNER_TEMP:?RUNNER_TEMP is not set}/apple-key.XXXXXX")
  file="$dir/AuthKey.p8"
  (umask 077 && printf '%s' "$API_KEY" | base64 -d > "$file")
  chmod 600 "$file"
  echo "APPLE_API_KEY=$file" >> "$github_env"
}

clean() {
  rm -rf "${RUNNER_TEMP:?RUNNER_TEMP is not set}"/apple-key.*
}

case "${1:-}" in
  check) check ;;
  key) key ;;
  clean) clean ;;
  *) echo "usage: scripts/apple-signing.sh check|key|clean" >&2; exit 2 ;;
esac
