#!/bin/sh
# SPDX-License-Identifier: GPL-3.0-only
# Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
# What the tmux session runs. A start that fails stays on the screen, to be read.
axiboard-server || {
  status=$?
  printf '\nAxiboard Server ended with status %s. Press enter to close this.\n' "$status"
  read -r _
}
