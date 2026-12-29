// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Settings view is on: the tab or the search, the rows that show and the selected one.
import { useState } from 'react';
import { useLoaded } from '../../ui/hooks';
import type { SettingRow } from './rows';
import { findSettings, rowsOfTab, type SettingsSources } from './search';
import type { SettingsTabKey } from './sections';
import { SETTINGS_EVENTS, readSettings, type SettingsData } from './store';
import { UPDATE_READ_EVERY_MS, readUpdate, readVersion } from './update';
import { usePoll } from './use-poll';

export interface SettingsPage {
  readonly tab: SettingsTabKey;
  readonly setTab: (tab: SettingsTabKey) => void;
  /** null while nothing is searched. */
  readonly query: string | null;
  readonly setQuery: (query: string | null) => void;
  readonly rows: readonly SettingRow[];
  /** How many settings the search found, in words. */
  readonly status: string;
  readonly selected: string | null;
  readonly setSelected: (id: string) => void;
  /** From a search result to the setting on its tab. */
  readonly goTo: (row: SettingRow) => void;
  readonly data: SettingsData | undefined;
  readonly error: string | null;
  readonly loading: boolean;
  readonly reload: () => void;
}

/** The settings, the update and the version, read; the update is read again while its tab shows. */
function useSources(tab: SettingsTabKey) {
  const settings = useLoaded('settings', readSettings, SETTINGS_EVENTS);
  const update = useLoaded('settings:update', readUpdate);
  const version = useLoaded('settings:version', readVersion);
  usePoll(tab === 'application' && Boolean(update.data), update.reload, UPDATE_READ_EVERY_MS);
  const sources: SettingsSources = { info: settings.data?.info, update: update.data, version: version.data };
  const reload = (): void => {
    settings.reload();
    update.reload();
  };
  return { sources, settings, reload };
}

export function useSettingsPage(): SettingsPage {
  const [tab, setTab] = useState<SettingsTabKey>('application');
  const [query, setQuery] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const { sources, settings, reload } = useSources(tab);
  const found = query === null ? null : findSettings(sources, query);
  // No row until the settings are first read: the cursor stays on the row it lands on, and the links are read at once.
  const reading = settings.loading && settings.data === undefined;
  const shown = reading ? [] : rowsOfTab(tab, sources);
  const rows = found ? found.groups.flatMap((group) => group.rows) : shown;
  const goTo = (row: SettingRow): void => {
    setTab(row.tab);
    setSelected(row.id);
    setQuery(null);
  };
  return { tab, setTab, query, setQuery, rows, status: found?.status ?? '', selected, setSelected, goTo, data: settings.data, error: settings.error, loading: settings.loading, reload };
}
