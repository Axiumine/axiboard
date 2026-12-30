# shellcheck shell=sh
# SPDX-License-Identifier: GPL-3.0-only
# Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
# The image puts this in /etc/profile.d. A session runs in a login shell, where /etc/profile sets PATH anew: without
# this, the folders that the image's PATH adds for the agents' installers would be lost there.
PATH="/home/axiboard/.local/bin:/home/axiboard/.opencode/bin:$PATH"
export PATH
