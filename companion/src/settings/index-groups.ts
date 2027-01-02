// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The index of the Settings on a computer, as the desktop's: the pages in groups.
import { SQUADS_WORDS } from '@axiboard/shared/agents-squads-text';
import type { PhoneSettingsTab } from './tabs';

/** The pages that are not a tab of the settings: a phone opens each on a screen of its own. */
export type OwnPage = 'installers' | 'squads';
export type IndexKey = PhoneSettingsTab | OwnPage;

export type IndexGroup = { name: string; items: { key: IndexKey; label: string }[] };

const GROUPS: readonly (readonly [string, readonly IndexKey[]])[] = [
  ['Connection', ['computer']],
  ['App', ['application', 'notifications', 'shortcuts', 'editor']],
  ['Sessions', ['agents', 'squads', 'improver', 'voice']],
  ['Tools', ['features', 'knowledge', 'installers']],
];

const OWN_PAGES: readonly { key: OwnPage; label: string }[] = [
  { key: 'installers', label: 'Installers' },
  { key: 'squads', label: SQUADS_WORDS.page },
];

/** The groups with the pages this computer has; a group with none is left out. */
export function settingsIndex(tabs: readonly { key: PhoneSettingsTab; label: string }[], own: Readonly<Record<OwnPage, boolean>>): IndexGroup[] {
  const all: { key: IndexKey; label: string }[] = [...tabs, ...OWN_PAGES.filter(({ key }) => own[key])];
  return GROUPS.map(([name, keys]) => ({ name, items: keys.flatMap((key) => all.filter((item) => item.key === key)) })).filter((group) => group.items.length);
}
