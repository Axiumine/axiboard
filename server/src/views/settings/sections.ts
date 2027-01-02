// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The tabs of Settings in the terminal: the desktop's pages, in the order of its index and with its words. Here too is
// which settings of the shared catalog show: not what only who sits at a desktop sets, nor what means nothing in a
// terminal.
import type { GlobalSettingsInfo } from '@axiboard/shared/remote/dto-review';
import { computerHas, fieldsFor, type CatalogTabKey, type SettingsField } from '@axiboard/shared/settings-fields';
import { isFieldShown } from '@axiboard/shared/settings-model';

export type CatalogTab = CatalogTabKey;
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
  { key: 'voice', label: 'Voice' },
  { key: 'features', label: 'Features' },
  { key: 'knowledge', label: 'Node Knowledge' },
  { key: 'installers', label: 'Installers' },
];

const CATALOG_TABS: readonly string[] = ['application', 'notifications', 'editor', 'agents', 'features', 'voice'];

export const isCatalogTab = (key: string): key is CatalogTab => CATALOG_TABS.includes(key);

/** The settings of the desktop's window: its fonts and the button of its mouse. */
const OF_THE_WINDOW: ReadonlySet<string> = new Set(['uiFont', 'codeFont', 'navBackDepth']);

/** What the terminal's editor does not draw (views/files): it has no small view of a file, keeps no line at the top and marks no spaces. */
const NOT_DRAWN: ReadonlySet<string> = new Set(['editorPrefs.minimap', 'editorPrefs.stickyScroll', 'editorPrefs.whitespace']);

/** The engine and the model for commands are chosen on their own rows (voice-engines.ts, voice-models.ts). */
const PICKED_APART: ReadonlySet<string> = new Set(['voiceEngine', 'voiceModel']);

/** What only who sits at a desktop sets: the screen, the window, the microphone. What the voice may do is set here too. */
const ofTheDesktop = ({ key, where }: SettingsField): boolean => where === 'computer' && !key.startsWith('voiceMay');

/** What a desktop alone sets, what is not drawn here, and what has rows of its own. */
export function isLeftOut(field: SettingsField): boolean {
  const { key } = field;
  return ofTheDesktop(field) || OF_THE_WINDOW.has(key) || NOT_DRAWN.has(key) || PICKED_APART.has(key);
}

/** The sections of a tab with the settings to show; a section with none is left out. */
export function sectionsOf(tab: CatalogTab, info: GlobalSettingsInfo): { section: string; fields: SettingsField[] }[] {
  const shown = (field: SettingsField): boolean => !isLeftOut(field) && isFieldShown(field, info.values) && computerHas(field, info) && (field.kind !== 'harnesses' || info.options.harnesses.length > 0);
  return fieldsFor(tab)
    .map(({ section, fields }) => ({ section, fields: fields.filter(shown) }))
    .filter(({ fields }) => fields.length > 0);
}
