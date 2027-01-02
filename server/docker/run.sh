#!/bin/sh
# SPDX-License-Identifier: GPL-3.0-only
# Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
# What the tmux session runs. A start that fails stays on the screen, to be read.
# The key this tmux keeps for itself (tmux.conf): the program refuses it as its prefix.
export AXIBOARD_IMAGE_KEY="ctrl+\\"
axiboard-server || {
  status=$?
  # A program that was killed could not give the terminal back: raw (Enter would not reach `read`), on the other screen,
  # with the mouse and the keys taken. Give it back here. The other screen is left with 1047, not 1049: 1049 also puts
  # the cursor back where the program began, and what a program that left by itself wrote last would be written over.
  stty sane
  printf '\033[?1000l\033[?1002l\033[?1003l\033[?1006l\033[?1004l\033[?2004l\033[<u\033[>4;0m\033[?1047l\033[?25h\033[0m'
  printf '\nAxiboard Server ended with status %s. Press enter to close this.\n' "$status"
  read -r _
}
