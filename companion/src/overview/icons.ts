// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type Ionicons from '@expo/vector-icons/Ionicons';

import type { IconName } from '@axiboard/shared/overview/types';

type Glyph = keyof typeof Ionicons.glyphMap;

/** The figure of each icon a widget can name (shared/src/overview/types.ts, IconName). `dot` has none: it is drawn. */
export const WIDGET_ICONS: Readonly<Record<Exclude<IconName, 'dot'>, Glyph>> = {
  session: 'terminal-outline',
  question: 'help-circle-outline',
  check: 'checkmark',
  cross: 'close',
  clock: 'time-outline',
  play: 'play-outline',
  pause: 'pause-outline',
  branch: 'git-branch-outline',
  pull: 'git-pull-request-outline',
  merge: 'git-merge-outline',
  issue: 'disc-outline',
  file: 'document-outline',
  folder: 'folder-outline',
  commit: 'git-commit-outline',
  tree: 'git-network-outline',
  job: 'hardware-chip-outline',
  money: 'cash-outline',
  tool: 'build-outline',
  server: 'server-outline',
  shield: 'shield-outline',
  graph: 'share-social-outline',
  phase: 'flag-outline',
  todo: 'square-outline',
  note: 'reader-outline',
  github: 'logo-github',
  gitlab: 'logo-gitlab',
};

/** What could not be read. */
export const TROUBLE_ICON: Glyph = 'warning-outline';
