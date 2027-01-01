#!/bin/sh
# SPDX-License-Identifier: GPL-3.0-only
# Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
# Starts Axiboard Server with the Node it carries, from wherever it is installed: the link in PATH is followed.
set -eu
root=$(dirname -- "$(dirname -- "$(readlink -f -- "$0")")")
AXIBOARD_SERVER_ROOT=$root
# How it was installed, which says how a new version is installed: the Docker image says so in its environment.
AXIBOARD_SERVER_INSTALL=${AXIBOARD_SERVER_INSTALL:-$(cat "$root/install-kind")}
export AXIBOARD_SERVER_ROOT AXIBOARD_SERVER_INSTALL
# No signal opens the debugger, not even in the moment before the program runs: through it another program could say yes.
exec "$root/node/bin/node" --disable-sigusr1 --experimental-ffi --disable-warning=ExperimentalWarning "$root/app/dist/out/tui/index.mjs" "$@"
