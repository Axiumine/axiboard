// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The tabs of Settings in the terminal and the settings each one has: the phone app's, without its own Computer tab,
// without what a server does not have (voice, the screen, dictation) and without what means nothing in a terminal
// (fonts, the colours and the sidebar of the window, the desktop's editor). Node Knowledge, Prompt Improver and the
// language servers have views in their own areas.
import type { GlobalSettingsInfo } from '@axiboard/shared/remote/dto-review';
import { computerHas, fieldsFor, type CatalogTabKey, type SettingsField } from '@axiboard/shared/settings-fields';
import { DESKTOP_TABS, isFieldShown } from '@axiboard/shared/settings-model';

export type CatalogTab = Exclude<CatalogTabKey, 'voice'>;
export type SettingsTabKey = CatalogTab | 'about';

// The Editor tab holds the preferences of the window's editor alone, so it is not here.
const CATALOG_TABS: readonly string[] = ['application', 'notifications', 'features', 'agents'];

const isCatalogTab = (key: string): key is CatalogTab => CATALOG_TABS.includes(key);

export const SETTINGS_TABS: readonly { key: SettingsTabKey; label: string }[] = [...DESKTOP_TABS.flatMap(({ key, label }) => (isCatalogTab(key) ? [{ key, label }] : [])), { key: 'about', label: 'About' }];

/** The settings of the desktop's window: its fonts and colours, its sidebar, its mouse, its own alerts. */
const OF_THE_WINDOW: ReadonlySet<string> = new Set(['uiFont', 'codeFont', 'accentColor', 'navBackDepth', 'visibleSessionCount', 'sidebarMessageCount', 'sessionMaxAgeDays', 'desktopNotifications', 'notificationsNumber']);

/** What only who sits at a desktop sets (the screen, the window), who thinks for the voice, and another area's switch. */
export function isLeftOut({ key, where }: SettingsField): boolean {
  return where === 'computer' || OF_THE_WINDOW.has(key) || key.startsWith('editorPrefs.') || key.startsWith('workReasoning') || key === 'languageServers';
}

/** The sections of a tab with the settings to show; a section with none is left out. */
export function sectionsOf(tab: CatalogTab, info: GlobalSettingsInfo): { section: string; fields: SettingsField[] }[] {
  const shown = (field: SettingsField): boolean => !isLeftOut(field) && isFieldShown(field, info.values) && computerHas(field, info) && (field.kind !== 'harnesses' || info.options.harnesses.length > 0);
  return fieldsFor(tab)
    .map(({ section, fields }) => ({ section, fields: fields.filter(shown) }))
    .filter(({ fields }) => fields.length > 0);
}
