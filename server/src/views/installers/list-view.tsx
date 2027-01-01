// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The installers: by category, what one is, and what installs it in a session or in the background.
import { categoriesOf, installerText, isInstalling, noInstallers } from '@axiboard/shared/installers-text';
import { isList } from '@axiboard/shared/is-record';
import type { DeviceInstaller, DeviceInstallers } from '@axiboard/shared/remote/dto-installers';
import { useState, type ReactNode } from 'react';
import type { KeyBinding, ViewProps } from '../../ui/contract';
import { useKeys, useLoaded, useShell } from '../../ui/hooks';
import { List, Message, Split, State, Tabs, useCopy } from '../../ui/kit';
import { preference, usePreference } from '../../ui/preferences';
import { useChatInsert } from '../agent-setup/from-chat';
import { pickMany } from '../forges/dialogs';
import { guarded, openMenu, openSettings, perform, type EntryJob, type Tools } from './actions';
import { INSTALLER_EVENTS, readInstallers } from './data';
import { Detail } from './detail';
import { Editor } from './editor';
import { categoryChoices, categoryEntries, installerDetail, installerRow, narrowedTo, SEVERAL, startCategory, widenedTo } from './model';
import { SESSION_EVENTS, pickSession, readSessions, type SessionRow } from './session';

const isWord = (value: unknown): value is string => typeof value === 'string';
/** The categories the list was narrowed to the last time, as the desktop remembers them. */
const CATEGORIES = preference<readonly string[] | null>('installerCategories', null, (stored) => (isList(stored) ? stored.filter(isWord) : undefined));

/** What stays while the form of an entry takes the place of the list. */
interface Page {
  /** The categories shown; null for all. */
  readonly categories: readonly string[] | null;
  readonly setCategories: (categories: readonly string[] | null) => void;
  readonly chosen: SessionRow | null;
  readonly chatOf: NonNullable<Tools['chatOf']>;
  /** The chosen session, asking for one when there is none. */
  readonly session: () => Promise<SessionRow | null>;
  readonly changeSession: () => void;
  readonly edit: (entry: DeviceInstaller | null) => void;
}

/** The session the installs go to: the one the view was opened for, else the one picked. */
function useSession(wanted: string | undefined): Pick<Page, 'chosen' | 'session' | 'changeSession'> {
  const { dialogs } = useShell();
  const sessions = useLoaded('installer-sessions', readSessions, SESSION_EVENTS);
  const [sessionId, setSessionId] = useState(wanted);
  const rows = sessions.data ?? [];
  const chosen = rows.find((row) => row.sessionId === sessionId) ?? null;
  const pick = async (): Promise<SessionRow | null> => {
    const picked = await pickSession(dialogs, rows);
    if (picked) setSessionId(picked.sessionId);
    return picked;
  };
  return { chosen, session: () => (chosen ? Promise.resolve(chosen) : pick()), changeSession: () => guarded(dialogs, 'Not changed', pick) };
}

function entryKeys(tools: Tools, job: EntryJob, edit: Page['edit'], copy: (text: string) => boolean): KeyBinding[] {
  const run = job.data.runs[job.entry.id];
  return [
    { key: 'i', label: 'insert', run: () => perform(tools, 'insert', job) },
    { key: 'r', label: 'run', run: () => perform(tools, 'run', job) },
    { key: 'b', label: isInstalling(run) ? 'cancel install' : 'background', run: () => perform(tools, isInstalling(run) ? 'cancel' : 'background', job) },
    { key: 'd', label: 'delete', run: () => perform(tools, 'delete', job) },
    { key: 'e', label: 'edit', run: () => edit(job.entry) },
    { key: 'c', label: 'copy link', run: () => copy(job.entry.url) },
  ];
}

/** A plain terminal has the prompt copied, as on the desktop. */
function promptKeys(tools: Tools, job: EntryJob, chosen: SessionRow | null): KeyBinding[] {
  return chosen?.isTerminal ? [{ key: 'p', label: 'copy prompt', run: () => perform(tools, 'copy', job) }] : [];
}

/** The categories as tabs, one at a time; "f" ticks several. */
function useCategories(data: DeviceInstallers, page: Page) {
  const { dialogs } = useShell();
  const narrowed = narrowedTo(data.installers, page.categories);
  const several = async (): Promise<void> => {
    const choices = categoriesOf(data.installers).map((category) => ({ id: category, title: category }));
    const picked = await pickMany(dialogs, 'Categories the list shows (none ticked: all)', choices, narrowed ?? []);
    if (picked) page.setCategories(picked.size ? [...picked] : null);
  };
  const choose = (id: string): void => {
    if (id !== SEVERAL) page.setCategories(id ? [id] : null);
  };
  return {
    shown: categoryEntries(data.installers, narrowed),
    tabs: categoryChoices(data.installers, narrowed),
    active: narrowed && narrowed.length > 1 ? SEVERAL : (narrowed?.join('') ?? ''),
    choose,
    keys: [{ key: 'f', label: 'categories', run: () => guarded(dialogs, 'Not filtered', several) }],
  };
}

interface BodyProps {
  readonly data: DeviceInstallers;
  readonly page: Page;
  readonly focused: boolean;
}

function Body({ data, page, focused }: BodyProps): ReactNode {
  const shell = useShell();
  const copy = useCopy();
  const tools = { ...shell, copy, chatOf: page.chatOf };
  const [selected, setSelected] = useState<string | null>(null);
  const [side, setSide] = useState<'left' | 'right'>('left');
  const { shown, tabs, active, choose, keys } = useCategories(data, page);
  const entry = shown.find((one) => one.id === selected);
  const jobOf = (one: DeviceInstaller): EntryJob => ({ entry: one, data, session: page.session });
  useKeys(focused, [
    ...(entry ? [...entryKeys(tools, jobOf(entry), page.edit, copy), ...promptKeys(tools, jobOf(entry), page.chosen)] : []),
    ...keys,
    { key: 'a', label: 'add', run: () => page.edit(null) },
    { key: 's', label: 'settings', run: () => openSettings(tools, data) },
    { key: 'o', label: 'session', run: page.changeSession },
    { key: 'tab', label: 'side', run: () => setSide(side === 'left' ? 'right' : 'left') },
  ]);
  const listFocused = focused && side === 'left';
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text={page.chosen ? `Session: ${page.chosen.title} · ${page.chosen.label}` : 'No session chosen (o)'} />
      <Tabs tabs={tabs} active={active} onChange={choose} focused={listFocused} />
      <Split
        side={side}
        onSide={setSide}
        left={<List items={shown} keyOf={(one) => one.id} row={(one) => installerRow(one, data.runs[one.id])} focused={listFocused} filterable textOf={installerText} onSelect={(one) => setSelected(one.id)} onOpen={(one) => openMenu(tools, jobOf(one))} empty={noInstallers(data.installers.length)} />}
        right={entry ? <Detail title={entry.name} lines={installerDetail(entry, data.runs[entry.id])} focused={focused && side === 'right'} /> : <Message text="No installer selected" />}
      />
    </box>
  );
}

interface FormProps extends BodyProps {
  readonly entry: DeviceInstaller | null;
  readonly onDone: () => void;
}

/** The form of an entry in the place of the list. What was written shows whatever categories the list was narrowed to. */
function EntryForm({ entry, data, page, focused, onDone }: FormProps): ReactNode {
  const narrowed = narrowedTo(data.installers, page.categories);
  const done = (saved?: string): void => {
    const widened = saved === undefined ? null : widenedTo(data.installers, narrowed, saved);
    if (widened) page.setCategories(widened);
    onDone();
  };
  return <Editor entry={entry} installers={data.installers} category={startCategory(narrowed)} focused={focused} onDone={done} />;
}

export function InstallersView({ target, focused }: ViewProps): ReactNode {
  const installers = useLoaded('installers', readInstallers, INSTALLER_EVENTS);
  const session = useSession(target.sessionId);
  const [categories, setCategories] = usePreference(CATEGORIES);
  const [editing, setEditing] = useState<{ entry: DeviceInstaller | null } | null>(null);
  const chatOf = useChatInsert(target);
  const page: Page = { categories, setCategories, chatOf, ...session, edit: (entry) => setEditing({ entry }) };
  const done = (): void => {
    setEditing(null);
    installers.reload();
  };
  return <State of={installers}>{(data) => (editing ? <EntryForm entry={editing.entry} data={data} page={page} focused={focused} onDone={done} /> : <Body data={data} page={page} focused={focused} />)}</State>;
}
