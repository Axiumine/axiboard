// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The files open beside each terminal, kept over a restart, as the desktop's panel keeps its tabs.
import { isList, isRecord } from '@axiboard/shared/is-record';
import { useContext, useEffect } from 'react';
import { NONE, sessionShows, showsOf, type Shows } from '../../ui/agent-shows';
import { useShell } from '../../ui/hooks';
import { preference, PreferencesContext } from '../../ui/preferences';

interface KeptTabs {
  readonly files: readonly string[];
  readonly active: string;
  readonly closed: boolean;
}

type Tabbed = Readonly<Record<string, KeptTabs>>;

/** The most sessions whose tabs are kept: those opened longest ago go. */
const MOST_TABBED = 40;

function tabsOf(stored: unknown): KeptTabs[] {
  const { files, active, closed } = isRecord(stored) ? stored : {};
  const paths = isList(files) ? files.filter((file): file is string => typeof file === 'string') : [];
  if (!paths.length) return [];
  return [{ files: paths, active: typeof active === 'string' && paths.includes(active) ? active : String(paths.at(-1)), closed: closed === true }];
}

export const PANEL_TABS = preference<Tabbed>('panel.tabs', {}, (stored) => (isRecord(stored) ? Object.fromEntries(Object.entries(stored).flatMap(([id, value]) => tabsOf(value).map((tabs) => [id, tabs] as const))) : undefined));

/** What is shown by now wins over what was kept. */
function restored(shows: Shows, kept: Tabbed): Shows {
  const opened = Object.entries(kept).map(([id, { files, active, closed }]) => [id, { ...NONE, files: files.map((filePath) => ({ filePath })), active, closed }] as const);
  return { ...shows, sessions: { ...Object.fromEntries(opened), ...shows.sessions } };
}

function tabbed(shows: Shows): Tabbed {
  const open = Object.keys(shows.sessions).flatMap((id) => {
    const { files, active, closed } = sessionShows(shows, id);
    return files.length ? [[id, { files: files.map((file) => file.filePath), active: String(active), closed }] as const] : [];
  });
  return Object.fromEntries(open.slice(-MOST_TABBED));
}

/** For as long as the interface runs: brings the kept tabs back, then keeps what changes. */
export function useKeptTabs(): void {
  const { link } = useShell();
  const preferences = useContext(PreferencesContext);
  useEffect(() => {
    const store = showsOf(link);
    store.set((was) => restored(was, preferences.get(PANEL_TABS)));
    return store.subscribe(() => {
      const next = tabbed(store.get());
      if (JSON.stringify(next) !== JSON.stringify(preferences.get(PANEL_TABS))) preferences.set(PANEL_TABS, next);
    });
  }, [link, preferences]);
}
