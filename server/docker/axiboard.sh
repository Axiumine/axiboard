#!/bin/sh
# SPDX-License-Identifier: GPL-3.0-only
# Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
# Opens Axiboard Server in this container: attaches to the tmux session it runs in, and starts it first when it is not
# running. Leave with ctrl+\ then d: it goes on running.
#
#   axiboard           open it
#   axiboard --start   only start it, when it is not running
set -eu
session() { tmux -u -L axiboard -f /usr/local/lib/axiboard/tmux.conf "$@"; }
if ! session has-session -t =axiboard 2>/dev/null; then
  # Of two that ask at once, the second finds the session the first made.
  session new-session -d -s axiboard -x 200 -y 50 /usr/local/lib/axiboard/run || session has-session -t =axiboard
fi
if [ "${1:-}" != --start ]; then exec tmux -u -L axiboard attach-session -t =axiboard; fi
