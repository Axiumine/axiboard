#!/bin/sh
# SPDX-License-Identifier: GPL-3.0-only
# Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
# Installs Axiboard Server in the home folder, without root, from a release on GitHub:
#
#   ~/.local/share/axiboard-server/<version>   the program (and the version installed before it)
#   ~/.local/share/axiboard-server/current     the one that runs
#   an older <version>                         a link to current: the sessions still open call their paths in it
#   ~/.local/bin/axiboard-server               a link to it
#
#   sh install-server.sh                       the latest release
#   sh install-server.sh --version 1.2.3       that release
#   sh install-server.sh --from FILE.tar.gz    an archive already downloaded, with FILE.tar.gz.sha256 beside it
#   sh install-server.sh --back                back to the version installed before
#   sh install-server.sh --uninstall           removes the program, not your data (~/.axiboard) and projects, and says
#                                              how to end the sessions still running
set -eu

repository=https://github.com/Axiumine/axiboard
latest_api=https://api.github.com/repos/Axiumine/axiboard/releases/latest
base=$HOME/.local/share/axiboard-server
link=$HOME/.local/bin/axiboard-server
work=
staging=

say() { printf '%s\n' "$*"; }

fail() {
  printf 'install-server: %s\n' "$*" >&2
  exit 1
}

cleanup() {
  if [ -n "$work" ]; then rm -rf -- "${work:?}"; fi
  if [ -n "$staging" ]; then rm -rf -- "${staging:?}"; fi
}

usage() {
  say "usage: sh install-server.sh [--version X.Y.Z | --from FILE.tar.gz | --back | --uninstall]"
}

# x64 or arm64.
architecture() {
  [ "$(uname -s)" = Linux ] || fail "Axiboard Server runs on Linux only"
  case $(uname -m) in
    x86_64 | amd64) say x64 ;;
    aarch64 | arm64) say arm64 ;;
    *) fail "there is no build for $(uname -m): only x64 and arm64" ;;
  esac
}

# The packed programs need glibc 2.34 or newer.
check_libc() {
  libc=$(getconf GNU_LIBC_VERSION 2>/dev/null || true)
  case $libc in
    'glibc '*) ;;
    *)
      if ldd --version 2>&1 | grep -qi musl; then
        fail "this system uses musl (as Alpine does): Axiboard Server needs glibc 2.34 or newer. Use the Docker image."
      fi
      fail "cannot tell which C library this is: glibc 2.34 or newer is needed"
      ;;
  esac
  libc=${libc#glibc }
  major=${libc%%.*}
  minor=${libc#*.}
  minor=${minor%%.*}
  if [ "$major" -lt 2 ] || { [ "$major" -eq 2 ] && [ "$minor" -lt 34 ]; }; then
    fail "glibc $libc is too old: 2.34 or newer is needed (Debian 12, Ubuntu 22.04, Fedora 35, RHEL 9)"
  fi
}

# fetch URL FILE
fetch() {
  if command -v curl >/dev/null 2>&1; then
    curl -fsSL --retry 3 -o "$2" "$1"
  elif command -v wget >/dev/null 2>&1; then
    wget -q -O "$2" "$1"
  else
    fail "curl or wget is needed to download"
  fi
}

# A version names a folder: digits first, and nothing a path could use.
check_version() {
  case $1 in
    *[!0-9A-Za-z.-]*) fail "not a version: $1" ;;
    [0-9]*) ;;
    *) fail "not a version: $1" ;;
  esac
}

latest_version() {
  fetch "$latest_api" "$work/latest.json" || fail "GitHub did not answer"
  sed -n 's/.*"tag_name"[[:space:]]*:[[:space:]]*"v\([^"]*\)".*/\1/p' "$work/latest.json" | head -n 1
}

# download VERSION ARCH: the archive and its checksum in $work.
download() {
  name=Axiboard-Server-$1-linux-$2.tar.gz
  say "Downloading Axiboard Server $1 ($2)..."
  fetch "$repository/releases/download/v$1/$name" "$work/$name" || fail "release v$1 has no $name"
  fetch "$repository/releases/download/v$1/$name.sha256" "$work/$name.sha256" || fail "release v$1 has no $name.sha256"
}

# verify ARCHIVE against ARCHIVE.sha256
verify() {
  [ -f "$1" ] || fail "there is no file $1"
  [ -f "$1.sha256" ] || fail "$1.sha256 is missing"
  want=$(awk 'NR == 1 { print $1 }' "$1.sha256")
  got=$(sha256sum "$1" | awk '{ print $1 }')
  [ "$want" = "$got" ] || fail "the SHA-256 of $1 is not the one in $1.sha256: nothing was installed"
}

# point TARGET LINK: the link changes in one step, and is never missing.
point() {
  ln -sfn "$1" "$2.new"
  mv -Tf "$2.new" "$2"
}

# The version a link of $base points to, or nothing.
version_of() {
  if [ -L "$base/$1" ]; then readlink "$base/$1"; fi
}

# Makes VERSION the one that runs; the one that ran becomes the previous one.
switch_to() {
  if [ -e "$link" ] && [ ! -L "$link" ]; then fail "$link is not a link of Axiboard Server: move it away first"; fi
  old=$(version_of current)
  if [ -n "$old" ] && [ "$old" != "$1" ]; then point "$old" "$base/previous"; fi
  point "$1" "$base/current"
  mkdir -p "${link%/*}"
  point "$base/current/bin/axiboard-server" "$link"
}

# Removes every installed version but the current and the previous one, and leaves a link to the current one in its
# place. The sessions started under a removed version outlive it in herdr-core, and their hooks still run its Node and
# its agent-guard.js by those paths: a path that is gone would let a command the guard refuses run.
prune() {
  kept=$(version_of current)
  before=$(version_of previous)
  for dir in "$base"/[0-9]*; do
    if [ "${dir##*/}" != "$kept" ] && [ "${dir##*/}" != "$before" ] && [ ! -L "$dir" ] && [ -f "$dir/bin/axiboard-server" ]; then
      mv "$dir" "$staging/pruned-${dir##*/}"
      ln -s current "$dir"
    fi
  done
}

# Takes away the folders an install that was killed left behind: those whose installer is gone, and those of more than
# a day ago. A folder is .new-<the installer's process>-XXXXXX; one of an older installer names no process, and goes
# by its age alone, unless `sweep_staging all` takes it with the program.
sweep_staging() {
  for dir in "$base"/.new-*; do
    if [ ! -d "$dir" ] || [ -L "$dir" ]; then continue; fi
    owner=${dir##*/.new-}
    case $owner in
      [0-9]*-*) owner=${owner%%-*} ;;
      *) owner= ;;
    esac
    if { [ -n "$owner" ] && ! kill -0 "$owner" 2>/dev/null; } ||
      { [ -z "$owner" ] && [ "${1:-}" = all ]; } ||
      [ -n "$(find "$dir" -maxdepth 0 -mmin +1440)" ]; then
      # One that cannot be removed, as that of an install run with sudo, stops no other install.
      rm -rf -- "${dir:?}" || say "Left behind, remove it by hand: $dir" >&2
    fi
  done
}

# install_archive ARCHIVE ARCH
install_archive() {
  folder=${1##*/}
  folder=${folder%.tar.gz}
  case $folder in
    Axiboard-Server-*-linux-"$2") ;;
    *) fail "$1 is not an archive of Axiboard Server for $2" ;;
  esac
  version=${folder#Axiboard-Server-}
  version=${version%-linux-*}
  check_version "$version"
  mkdir -p "$base"
  sweep_staging
  staging=$(mktemp -d "$base/.new-$$-XXXXXX")
  tar -xzf "$1" -C "$staging"
  new=$staging/$folder
  [ -x "$new/bin/axiboard-server" ] || fail "$1 is not an Axiboard Server archive"
  if ! "$new/node/bin/node" -v >/dev/null 2>"$staging/node.log"; then
    cat "$staging/node.log" >&2
    fail "its Node does not start. With libatomic.so.1 missing: apt install libatomic1 (Debian, Ubuntu) or dnf install libatomic (Fedora, RHEL)"
  fi
  if [ -e "$base/$version" ] || [ -L "$base/$version" ]; then mv "$base/$version" "$staging/replaced"; fi
  mv "$new" "$base/$version"
  switch_to "$version"
  prune
  say "Axiboard Server $version is installed: $link"
}

go_back() {
  before=$(version_of previous)
  if [ -z "$before" ] || [ ! -x "$base/$before/bin/axiboard-server" ]; then fail "there is no version installed before this one"; fi
  switch_to "$before"
  say "Axiboard Server is back to $before."
}

uninstall() {
  if [ -L "$link" ]; then
    case $(readlink "$link") in
      "$base"/*) rm -f -- "$link" ;;
    esac
  fi
  # The links first: they point to current, and a link is removed, never what it points to.
  for dir in "$base"/[0-9]*; do
    if [ -L "$dir" ]; then rm -f -- "$dir"; fi
  done
  for dir in "$base"/[0-9]*; do
    if [ -f "$dir/bin/axiboard-server" ]; then rm -rf -- "${dir:?}"; fi
  done
  # What a download or a switch that was cut short left behind.
  for dir in "$base"/.download-*; do
    if [ -d "$dir" ]; then rm -rf -- "${dir:?}"; fi
  done
  sweep_staging all
  rm -f -- "$base/current" "$base/previous" "$base/current.new" "$base/previous.new"
  rmdir -- "$base" 2>/dev/null || true
  say "Axiboard Server is removed."
  left_behind
}

# What stays after the removal, and how to end the sessions that herdr-core goes on running: the program that could end
# them is gone, but herdr-core is not, as it runs from a copy in the data folder.
left_behind() {
  data=${AXIBOARD_DATA_DIR:-$HOME/.axiboard}
  # The name of the herdr-core session, as the program makes it (src/main/hc-engine.ts).
  session=axiboard
  if [ -n "${AXIBOARD_DATA_DIR:-}" ]; then
    data=$(realpath -ms -- "$data")
    session=axiboard-$(printf '%s' "$data" | sha1sum | cut -c 1-8)
  fi
  state=${XDG_STATE_HOME:-$HOME/.local/state}/herdr-core
  projects=$HOME/Axiboard
  if [ -d "$data" ] && [ -d "$projects" ]; then
    say "These folders stay: $data (your data) and $projects (your projects)."
  elif [ -d "$data" ]; then
    say "This folder stays: $data (your data)."
  elif [ -d "$projects" ]; then
    say "This folder stays: $projects (your projects)."
  fi
  [ -d "$state/$session" ] || return 0
  say "The folder $state stays: it holds the sessions."
  # One installed on the computer comes first, as for the program: its own installer puts it in ~/.local/bin, which may
  # not be in the PATH.
  core=$(command -v herdr-core || true)
  if [ -z "$core" ] && [ -x "$HOME/.local/bin/herdr-core" ]; then core=$HOME/.local/bin/herdr-core; fi
  if [ -z "$core" ]; then core=$(printf '%s\n' "$data"/server/hc/*/herdr-core | sort -V | tail -n 1); fi
  if [ ! -x "$core" ]; then
    say "Sessions that are still running go on: end their programs, or install Axiboard Server again."
    return 0
  fi
  say "Sessions that are still running go on, and their hooks call files that are gone. This ends them all:"
  say "  HC_SESSION=$session \"$core\" server stop"
  say "Not while the Axiboard app is in use on this computer with the same data: its sessions are the same, and would end too."
}

# What to say about what the system does not have.
hints() {
  command -v git >/dev/null 2>&1 || say "git is missing: Axiboard needs it (apt install git, dnf install git)."
  command -v ps >/dev/null 2>&1 || say "ps is missing: the Processes view needs it (apt install procps, dnf install procps-ng)."
  case :$PATH: in
    *:"${link%/*}":*) say "Start it with: axiboard-server" ;;
    *) say "${link%/*} is not in your PATH. Start it with: $link" ;;
  esac
  say "It runs while it is open: to keep schedules, notifications and phone access on, run it inside tmux."
}

# install_release VERSION ARCHIVE: the archive given, or the release of VERSION (the latest one when empty).
install_release() {
  arch=$(architecture)
  check_libc
  work=$(mktemp -d)
  archive=$2
  if [ -z "$archive" ]; then
    wanted=$1
    if [ -z "$wanted" ]; then wanted=$(latest_version); fi
    check_version "$wanted"
    download "$wanted" "$arch"
    archive=$work/Axiboard-Server-$wanted-linux-$arch.tar.gz
  fi
  verify "$archive"
  install_archive "$archive" "$arch"
  hints
}

main() {
  trap cleanup EXIT
  trap 'exit 1' INT TERM HUP
  wanted=
  archive=
  while [ $# -gt 0 ]; do
    case $1 in
      --version | --from)
        [ $# -ge 2 ] || fail "$1 needs a value"
        if [ "$1" = --version ]; then wanted=${2#v}; else archive=$2; fi
        shift 2
        ;;
      --back) go_back && return ;;
      --uninstall) uninstall && return ;;
      -h | --help) usage && return ;;
      *) usage >&2 && fail "unknown option $1" ;;
    esac
  done
  install_release "$wanted" "$archive"
}

# In a function, called last: a script cut short while it is piped into sh runs nothing.
main "$@"
