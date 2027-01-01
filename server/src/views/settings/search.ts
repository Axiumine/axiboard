// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The rows of each tab, and the search through all of them: what matches, and in which order, is the shared model's,
// as on the desktop and the phone.
import type { GlobalSettingsInfo } from '@axiboard/shared/remote/dto-review';
import { SEARCH_GROUPS, searchSettings, searchStatus, searchWhere } from '@axiboard/shared/settings-model';
import { aboutRows } from './about';
import { awayLinkRows, linkRows } from './links';
import { catalogRows, type SettingRow } from './rows';
import { SETTINGS_TABS, type SettingsTabKey } from './sections';
import { updateRows, type UpdateData } from './update';

/** What has been read; a tab whose data is missing gives no rows of it. */
export interface SettingsSources {
  readonly info?: GlobalSettingsInfo | undefined;
  readonly update?: UpdateData | null | undefined;
  readonly version?: string | null | undefined;
}

export function rowsOfTab(tab: SettingsTabKey, { info, update, version }: SettingsSources): SettingRow[] {
  if (tab === 'about') return aboutRows(version);
  const settings = info ? catalogRows(tab, info) : [];
  if (tab === 'agents') return [...settings, ...awayLinkRows()];
  return tab === 'application' ? [...settings, ...(update ? updateRows(update) : []), ...linkRows()] : settings;
}

/** “Tab › Section” of a row. */
export function whereOf({ tab, section }: SettingRow): string {
  const labels = SETTINGS_TABS.filter(({ key }) => key === tab).map(({ label }) => label);
  return searchWhere(labels.join(''), section);
}

export interface SettingsFound {
  /** The line above the results; '' without a query. */
  readonly status: string;
  /** Found in titles, then in descriptions; a group with nothing is left out. */
  readonly groups: readonly { label: string; rows: readonly SettingRow[] }[];
}

export function findSettings(sources: SettingsSources, query: string): SettingsFound {
  const entries = SETTINGS_TABS.flatMap(({ key }) => rowsOfTab(key, sources)).map((row) => ({ title: row.title, description: row.help, row }));
  const found = searchSettings(entries, query);
  const groups = SEARCH_GROUPS.map(({ key, label }) => ({ label, rows: found[key].map(({ row }) => row) })).filter(({ rows }) => rows.length > 0);
  return { status: searchStatus(query, found.titles.length + found.descriptions.length), groups };
}
