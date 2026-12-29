#!/bin/sh
# SPDX-License-Identifier: GPL-3.0-only
# Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
# The life of the container: tini runs this until `docker stop`. Quitting the program must not end the container, with
# its herdr-core and every session, so the program runs in tmux (axiboard.sh) and nothing is drawn here.
set -eu
program='Axiboard-Server/app/dist/out/tui/index.mjs'

# docker stop: the program quits in order before the container goes.
stop() {
  trap '' TERM INT HUP
  pkill -TERM -f "$program" || true
  while pgrep -f "$program" >/dev/null; do sleep 0.2; done
  exit 0
}
trap stop TERM INT HUP

axiboard --start
echo 'Axiboard Server is running. Open it with: docker exec -it <container> axiboard'
while :; do
  sleep 3600 &
  wait "$!" || true
done
