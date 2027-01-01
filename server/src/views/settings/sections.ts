// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The tabs of Settings in the terminal: the desktop's pages, in the order of its index and with its words, without
// Voice (a server has no dictation and no voice window yet). Here too is which settings of the shared catalog show:
// not what only who sits at a desktop sets, nor what means nothing in a terminal.
import type { GlobalSettingsInfo } from '@axiboard/shared/remote/dto-review';
import { computerHas, fieldsFor, type CatalogTabKey, type SettingsField } from '@axiboard/shared/settings-fields';
import { isFieldShown } from '@axiboard/shared/settings-model';

export type CatalogTab = Exclude<CatalogTabKey, 'voice'>;
export type SettingsTabKey = CatalogTab | 'shortcuts' | 'claude' | 'squads' | 'improver' | 'knowledge' | 'installers';

/** The desktop's index, App then Sessions then Tools (renderer/views/settings/SettingsForm.tsx). */
export const SETTINGS_TABS: readonly { key: SettingsTabKey; label: string }[] = [
  { key: 'application', label: 'Application' },
  { key: 'notifications', label: 'Notifications' },
  { key: 'editor', label: 'Editor' },
  { key: 'shortcuts', label: 'Shortcuts' },
  { key: 'claude', label: 'Claude Code' },
  { key: 'agents', label: 'CLIs' },
  { key: 'squads', label: 'Agents & Squads' },
  { key: 'improver', label: 'Prompt Improver' },
  { key: 'features', label: 'Features' },
  { key: 'knowledge', label: 'Node Knowledge' },
  { key: 'installers', label: 'Installers' },
];

const CATALOG_TABS: readonly string[] = ['application', 'notifications', 'editor', 'agents', 'features'];

export const isCatalogTab = (key: string): key is CatalogTab => CATALOG_TABS.includes(key);

/** The settings of the desktop's window: its fonts and the button of its mouse. */
const OF_THE_WINDOW: ReadonlySet<string> = new Set(['uiFont', 'codeFont', 'navBackDepth']);

/** What the terminal's editor does not draw (views/files): it has no small view of a file, keeps no line at the top and marks no spaces. */
const NOT_DRAWN: ReadonlySet<string> = new Set(['editorPrefs.minimap', 'editorPrefs.stickyScroll', 'editorPrefs.whitespace']);

/** What only who sits at a desktop sets (the screen, the window), what is not drawn here, and who thinks for the voice. */
export function isLeftOut({ key, where }: SettingsField): boolean {
  return where === 'computer' || OF_THE_WINDOW.has(key) || NOT_DRAWN.has(key) || key.startsWith('workReasoning');
}

/** The sections of a tab with the settings to show; a section with none is left out. */
export function sectionsOf(tab: CatalogTab, info: GlobalSettingsInfo): { section: string; fields: SettingsField[] }[] {
  const shown = (field: SettingsField): boolean => !isLeftOut(field) && isFieldShown(field, info.values) && computerHas(field, info) && (field.kind !== 'harnesses' || info.options.harnesses.length > 0);
  return fieldsFor(tab)
    .map(({ section, fields }) => ({ section, fields: fields.filter(shown) }))
    .filter(({ fields }) => fields.length > 0);
}
