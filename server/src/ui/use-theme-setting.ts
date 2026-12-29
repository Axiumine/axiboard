// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The theme the user chose in Settings, on the computer or on a phone: the terminal follows it.
import { useRenderer } from '@opentui/react';
import { useEffect } from 'react';
import { useLoaded } from './hooks';
import { themeOf, type Theme } from './theme';

export function useThemeSetting(onTheme: (theme: Theme) => void): void {
  const renderer = useRenderer();
  const read = useLoaded('global-settings', (link) => (link.has('get-global-settings') ? link.request('get-global-settings') : Promise.resolve(null)), ['global-settings-changed']);
  const chosen = (read.data?.values as { appTheme?: unknown } | undefined)?.appTheme;
  useEffect(() => onTheme(themeOf(chosen, renderer.themeMode ?? 'dark')), [chosen, renderer, onTheme]);
}
