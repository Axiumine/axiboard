// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The installers: by category, what one is, and what installs it in a session or in the background.
import { installerText, isInstalling, noInstallers } from '@axiboard/shared/installers-text';
import type { DeviceInstaller, DeviceInstallers } from '@axiboard/shared/remote/dto-installers';
import { useState, type ReactNode } from 'react';
import type { KeyBinding, ViewProps } from '../../ui/contract';
import { useKeys, useLoaded, useShell } from '../../ui/hooks';
import { List, Message, Split, State, Tabs, useCopy } from '../../ui/kit';
import { guarded, openMenu, openSettings, perform, type EntryJob, type Tools } from './actions';
import { INSTALLER_EVENTS, readInstallers } from './data';
import { Detail } from './detail';
import { Editor } from './editor';
import { categoryChoices, categoryEntries, installerDetail, installerRow } from './model';
import { SESSION_EVENTS, pickSession, readSessions, type SessionRow } from './session';
import { SETTINGS_NOTE } from './settings';

/** What stays while the form of an entry takes the place of the list. */
interface Page {
  readonly category: string;
  readonly setCategory: (category: string) => void;
  readonly chosen: SessionRow | null;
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

interface BodyProps {
  readonly data: DeviceInstallers;
  readonly page: Page;
  readonly focused: boolean;
}

function Body({ data, page, focused }: BodyProps): ReactNode {
  const tools = useShell();
  const copy = useCopy();
  const [selected, setSelected] = useState<string | null>(null);
  const [side, setSide] = useState<'left' | 'right'>('left');
  const shown = categoryEntries(data.installers, page.category);
  const entry = shown.find((one) => one.id === selected);
  const jobOf = (one: DeviceInstaller): EntryJob => ({ entry: one, data, session: page.session });
  useKeys(focused, [
    ...(entry ? entryKeys(tools, jobOf(entry), page.edit, copy) : []),
    { key: 'a', label: 'add', run: () => page.edit(null) },
    { key: 's', label: 'settings', run: () => openSettings(tools, data) },
    { key: 'o', label: 'session', run: page.changeSession },
    { key: 'tab', label: 'side', run: () => setSide(side === 'left' ? 'right' : 'left') },
  ]);
  const listFocused = focused && side === 'left';
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text={page.chosen ? `Session: ${page.chosen.title} · ${page.chosen.label}` : 'No session chosen (o)'} />
      <Tabs tabs={categoryChoices(data.installers)} active={page.category} onChange={page.setCategory} focused={listFocused} />
      <Split
        side={side}
        onSide={setSide}
        left={<List items={shown} keyOf={(one) => one.id} row={(one) => installerRow(one, data.runs[one.id])} focused={listFocused} filterable textOf={installerText} onSelect={(one) => setSelected(one.id)} onOpen={(one) => openMenu(tools, jobOf(one))} empty={noInstallers(data.installers.length)} />}
        right={entry ? <Detail title={entry.name} lines={installerDetail(entry, data.runs[entry.id])} note={SETTINGS_NOTE} focused={focused && side === 'right'} /> : <Message text="No installer selected" />}
      />
    </box>
  );
}

export function InstallersView({ target, focused }: ViewProps): ReactNode {
  const installers = useLoaded('installers', readInstallers, INSTALLER_EVENTS);
  const session = useSession(target.sessionId);
  const [category, setCategory] = useState('');
  const [editing, setEditing] = useState<{ entry: DeviceInstaller | null } | null>(null);
  const page: Page = { category, setCategory, ...session, edit: (entry) => setEditing({ entry }) };
  const done = (): void => {
    setEditing(null);
    installers.reload();
  };
  return <State of={installers}>{(data) => (editing ? <Editor entry={editing.entry} installers={data.installers} focused={focused} onDone={done} /> : <Body data={data} page={page} focused={focused} />)}</State>;
}
