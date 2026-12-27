// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The command palette's commands of Settings and of the window: a page of Settings (in the main window, which has them), the theme
// (a second choice), the zoom of the window and compacting the database, which says how it went in a toast.
import { DEFAULT_THEME_ID, DEFAULT_THEME_NAME, listAppThemes } from '../../../../shared/src/app-themes';
import { compactedText } from '../../../../shared/src/maintenance-text';
import { projectWindow, sessionWindow } from '../../app/shell/window-mode';
import { filesKeyHint } from '../files-common/keys';
import { gitCommitToast } from '../git-changes/commit-dialog';
import { settingsMain } from '../settings/SettingsPanel';
import { SETTINGS_PAGES } from '../../../common/shortcuts/app-commands';
import { keysOf } from '../../../common/unknown-values';
import type { SettingsPage } from '../../../common/shortcuts/app-commands';
import type { PaletteCommand } from './palette-commands';

const own = (id: string, label: string, keys: string, run: () => unknown): PaletteCommand => ({ id, label, group: 'App', keys, run });

/** Settings, on one of its pages; false when the page is not there. */
export async function openSettingsPage(page: SettingsPage): Promise<boolean> {
  await settingsMain()?.openSettingsViewer('global');
  const tab = document.getElementById(`sv-tab-${page}`);
  tab?.click();
  return !!tab;
}

/** The theme, now and for the next starts, as Settings › Application sets it. */
async function setTheme(id: string): Promise<void> {
  window.AppTheme?.apply(id);
  await window.api.patchSetting('global', { appTheme: id });
}

async function compact(): Promise<void> {
  const answer = await window.api.compactDatabase();
  gitCommitToast('error' in answer ? `The database was not compacted. ${answer.error}` : compactedText(answer));
}

const themes = (): Promise<PaletteCommand[]> =>
  Promise.resolve(
    [{ id: DEFAULT_THEME_ID, name: DEFAULT_THEME_NAME, category: 'builtin' }, ...listAppThemes()].map((theme) => ({
      id: `theme:${theme.id}`,
      label: theme.name,
      group: theme.category === 'builtin' ? 'Theme' : 'Community theme',
      keys: '',
      transient: true as const,
      run: () => setTheme(theme.id),
    })),
  );

export function settingsCommands(): PaletteCommand[] {
  const pages = projectWindow() || sessionWindow() ? [] : keysOf(SETTINGS_PAGES).map((page) => own(`settings:${page}`, `Settings: ${SETTINGS_PAGES[page]}`, '', () => openSettingsPage(page)));
  return [
    ...pages,
    { ...own('app:theme', 'Change theme…', '', () => undefined), choices: themes },
    own('app:zoom-in', 'Zoom in', filesKeyHint('⌘=', 'Ctrl+='), () => {
      window.api.zoomPage(1);
    }),
    own('app:zoom-out', 'Zoom out', filesKeyHint('⌘-', 'Ctrl+-'), () => {
      window.api.zoomPage(-1);
    }),
    own('app:zoom-reset', 'Reset the zoom', filesKeyHint('⌘0', 'Ctrl+0'), () => {
      window.api.zoomPage(0);
    }),
    own('app:compact', 'Compact the database', '', compact),
  ];
}
