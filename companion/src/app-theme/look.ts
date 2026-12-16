// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { DEFAULT_THEME_ID, getAppTheme } from '@axiboard/shared/app-themes';

/** What decides the app's colours: the theme, 'axiboard' being the app's own look. */
export type Look = { theme: string };

export const DEFAULT_LOOK: Look = { theme: DEFAULT_THEME_ID };

/** The look of a theme id: the default one for an unknown id (a newer computer's theme) or none (a computer from before themes). */
export function lookOf(id: unknown): Look {
  const theme = typeof id === 'string' ? getAppTheme(id) : null;
  return theme ? { theme: theme.id } : DEFAULT_LOOK;
}

export const lookKey = (look: Look): string => look.theme;
