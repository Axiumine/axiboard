// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { needShell } from '../shell';

// expo-web-browser on a computer: the system's own browser.

export async function openBrowserAsync(url: string, _options?: object): Promise<{ type: 'opened' }> {
  await needShell().openExternal(url);
  return { type: 'opened' };
}
