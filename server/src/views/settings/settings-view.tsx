// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Settings: the desktop's pages as tabs, and a search through all of them. A change is saved as it is made.
import type { SaveNote } from '@axiboard/shared/settings-fields';
import { useContext, useMemo, type ReactNode } from 'react';
import type { KeyBinding, ViewProps } from '../../ui/contract';
import { useKeys, useShell } from '../../ui/hooks';
import { List, Message, Tabs, TextField, useCopy, useTheme, type ListRow } from '../../ui/kit';
import { PreferencesContext } from '../../ui/preferences';
import { Details } from './details';
import { editRow } from './edit';
import type { SettingRow } from './rows';
import { whereOf } from './search';
import { SETTINGS_TABS } from './sections';
import { createSave, type Save } from './store';
import { runUpdate } from './update';
import { useNote } from './use-note';
import { useSettingsPage, type SettingsPage } from './use-settings-page';

const TABS = SETTINGS_TABS.map(({ key, label }) => ({ id: key, title: label }));

function showTab({ setTab }: SettingsPage, id: string): void {
  for (const { key } of SETTINGS_TABS.filter((tab) => tab.key === id)) setTab(key);
}

/** An update says for itself how it went: only why it could not be asked is noted. */
const refusal = (note: SaveNote | null): SaveNote | null => (note && 'error' in note ? note : null);

/** What Enter does on a row. */
function useOpenRow({ data, reload }: SettingsPage) {
  const { link, dialogs, navigation } = useShell();
  const copy = useCopy();
  const preferences = useContext(PreferencesContext);
  const save: Save = useMemo(() => createSave(link), [link]);
  const { note, report } = useNote();
  const open = (row: SettingRow): void => {
    if (row.opens) navigation.open(row.opens, row.focus ? { focusOn: row.focus } : {});
    else if (row.press) report(row.id, row.press({ link, dialogs, navigation, preferences, copy }), reload);
    else if (row.action) report(row.id, runUpdate(row.action, link, dialogs).then(refusal), reload);
    else if (row.field && data) report(row.id, editRow(row, { dialogs, info: data.info, clis: data.clis, save }), reload);
    else copy(row.value);
  };
  return { open, note };
}

interface SearchLineProps {
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly focused: boolean;
}

function SearchLine({ value, onChange, focused }: SearchLineProps): ReactNode {
  const theme = useTheme();
  return (
    <box flexDirection="row" flexShrink={0} height={1}>
      <text fg={theme.accent}>{'Search settings: '}</text>
      <TextField value={value} onChange={onChange} focused={focused} />
    </box>
  );
}

function Head({ page, focused }: { readonly page: SettingsPage; readonly focused: boolean }): ReactNode {
  return (
    <>
      {page.query === null ? <Tabs tabs={TABS} active={page.tab} onChange={(id) => showTab(page, id)} focused={focused} /> : <SearchLine value={page.query} onChange={page.setQuery} focused={focused} />}
      {page.error ? <Message text={`Error: ${page.error}`} tone="danger" /> : null}
      {page.status ? <Message text={page.status} /> : null}
    </>
  );
}

const searchKeys = ({ query, setQuery }: SettingsPage): KeyBinding[] => (query === null ? [{ key: '/', label: 'search', run: () => setQuery('') }] : [{ key: 'escape', label: 'clear', run: () => setQuery(null) }]);

function emptyText({ query, loading }: SettingsPage): string {
  if (query !== null) return '';
  return loading ? 'Loading…' : 'Nothing here';
}

/**
 * The buttons of the updates stand in for each other, as "Check for Updates" makes way for "Download": the cursor stays
 * with them. Any other row that goes leaves it to one like it.
 */
const kindOfRow = (row: SettingRow): string => (row.action ? 'update' : `${row.section}/${row.kind}`);

export function SettingsView({ target, focused }: ViewProps): ReactNode {
  const page = useSettingsPage(target);
  const { open, note } = useOpenRow(page);
  useKeys(focused, searchKeys(page));
  const searching = page.query !== null;
  const row = page.rows.find((one) => one.id === page.selected);
  // What the search finds are other rows than a tab's: coming back from it is no slide of them.
  const rowsOf = searching ? 'search' : page.tab;
  const listRow = (one: SettingRow): ListRow => ({ title: one.title, detail: searching ? `${one.value} · ${whereOf(one)}` : one.value });
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} minHeight={1}>
      <Head page={page} focused={focused} />
      <List items={page.rows} keyOf={(one) => one.id} row={listRow} focused={focused} kindOf={searching ? undefined : kindOfRow} of={rowsOf} selected={page.selected} onSelect={(one) => page.setSelected(one.id)} onOpen={searching ? page.goTo : open} empty={emptyText(page)} />
      {row ? <Details where={whereOf(row)} help={row.help} note={note?.id === row.id ? note.note : undefined} /> : null}
    </box>
  );
}
