// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The index of the Settings on a computer, as the desktop's: the pages in groups.
import type { PhoneSettingsTab } from './tabs';

export type IndexKey = PhoneSettingsTab | 'installers';

export type IndexGroup = { name: string; items: { key: IndexKey; label: string }[] };

const GROUPS: readonly (readonly [string, readonly IndexKey[]])[] = [
  ['Connection', ['computer']],
  ['App', ['application', 'notifications', 'editor']],
  ['Sessions', ['agents', 'improver', 'voice']],
  ['Tools', ['features', 'knowledge', 'installers']],
];

/** The groups with the pages this computer has; a group with none is left out. */
export function settingsIndex(tabs: readonly { key: PhoneSettingsTab; label: string }[], installers: boolean): IndexGroup[] {
  const all: { key: IndexKey; label: string }[] = [...tabs, ...(installers ? [{ key: 'installers' as const, label: 'Installers' }] : [])];
  return GROUPS.map(([name, keys]) => ({ name, items: keys.flatMap((key) => all.filter((item) => item.key === key)) })).filter((group) => group.items.length);
}
