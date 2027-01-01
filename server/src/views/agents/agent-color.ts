// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The colour of an agent, painted by the theme as the desktop paints it.
import { agentPlainColor } from '@axiboard/shared/agent-profile';
import { createRecolor, getAppTheme } from '@axiboard/shared/app-themes';
import type { Theme } from '../../ui/theme';

export function agentColorOf(theme: Theme, name: string): string {
  const plain = agentPlainColor(name);
  return plain === null ? theme.accent : createRecolor(getAppTheme(theme.id)).color(plain);
}
