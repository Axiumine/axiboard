// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Settings view is on: the tab or the search, the rows that show and the selected one. Another view opens it
// on a tab, and on a row of it, with focusOn { tab, row }.
import { useEffect, useRef, useState } from 'react';
import type { ViewTarget } from '../../ui/contract';
import { useLoaded } from '../../ui/hooks';
import { UPDATE_EVENTS, readVersion } from '../../ui/update';
import { OTHER_EVENTS, readOtherClis } from '../sessions/other-clis';
import { ACCOUNT_EVENTS, readAccounts } from './accounts';
import { AWAY_EVENTS, readAway } from './away';
import type { SettingRow } from './rows';
import { findSettings, rowsOfTab, type SettingsSources } from './search';
import { SETTINGS_TABS, type SettingsTabKey } from './sections';
import { SETTINGS_EVENTS, readSettings, type SettingsData } from './store';
import { readUpdate } from './update';
import { useVoiceSources, useWorkSources } from './use-voice-settings';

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

interface Read {
  readonly loading: boolean;
  readonly data: unknown;
}

const unread = ({ loading, data }: Read): boolean => loading && data === undefined;

/** What the tabs show, read. */
function useSources(tab: SettingsTabKey) {
  const settings = useLoaded('settings', readSettings, SETTINGS_EVENTS);
  const update = useLoaded('settings:update', readUpdate, UPDATE_EVENTS);
  const version = useLoaded('settings:version', readVersion);
  const away = useLoaded('settings:away', readAway, AWAY_EVENTS);
  const accounts = useLoaded('settings:accounts', readAccounts, ACCOUNT_EVENTS);
  const others = useLoaded('settings:other-clis', readOtherClis, OTHER_EVENTS);
  const voice = useVoiceSources(tab);
  const work = useWorkSources(tab);
  const sources: SettingsSources = {
    info: settings.data?.info,
    update: update.data,
    version: version.data,
    away: away.data,
    accounts: accounts.data,
    otherClis: others.data,
    speech: voice.speech,
    localModel: voice.localModel,
    thinkers: work.thinkers,
  };
  const reload = (): void => {
    for (const read of [settings, update, away, accounts, others, voice, work]) read.reload();
  };
  // Why something of this tab is not there, in the engine's words.
  const errors: Partial<Record<SettingsTabKey, readonly (string | null)[]>> = { agents: [away.error, others.error, work.error], claude: [accounts.error], voice: [voice.error] };
  const error = [settings.error, ...(errors[tab] ?? [])].find(Boolean) ?? null;
  // No row until what the tab shows is first read: the cursor stays on the row it lands on, and a row another view
  // asks for is still wanted when it comes.
  const own: Partial<Record<SettingsTabKey, Read>> = { application: update, agents: away, claude: accounts };
  const ownRead = own[tab];
  const reading = unread(settings) || (ownRead !== undefined && unread(ownRead)) || (tab === 'voice' && voice.reading);
  const data: SettingsData | undefined = settings.data && { ...settings.data, clis: work.withLocal(settings.data.clis) };
  return { sources, data, reading, error, reload };
}

/** Goes where another view asks, each time it opens this one: a target is the same object while it says the same. */
function useAsked(target: ViewTarget, go: (tab: SettingsTabKey, row: string | undefined) => void): void {
  const latest = useRef(go);
  latest.current = go;
  useEffect(() => {
    const wanted = target.focusOn?.['tab'];
    const row = target.focusOn?.['row'];
    for (const { key } of SETTINGS_TABS.filter((one) => one.key === wanted)) latest.current(key, row);
  }, [target]);
}

export function useSettingsPage(target: ViewTarget): SettingsPage {
  const [tab, setTab] = useState<SettingsTabKey>('application');
  const [query, setQuery] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const { sources, data, reading, error, reload } = useSources(tab);
  useAsked(target, (wanted, row) => {
    setTab(wanted);
    setQuery(null);
    if (row) setSelected(row);
  });
  const found = query === null ? null : findSettings(sources, query);
  const shown = reading ? [] : rowsOfTab(tab, sources);
  const rows = found ? found.groups.flatMap((group) => group.rows) : shown;
  const goTo = (row: SettingRow): void => {
    setTab(row.tab);
    setSelected(row.id);
    setQuery(null);
  };
  return { tab, setTab, query, setQuery, rows, status: found?.status ?? '', selected, setSelected, goTo, data, error, loading: reading, reload };
}
