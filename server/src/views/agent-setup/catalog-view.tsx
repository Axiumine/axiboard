// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The command catalog of a project: of one of its sessions, and for a plain terminal of one CLI.
import { cliLabel } from '@axiboard/shared/command-catalog-model';
import { projectOf } from '@axiboard/shared/session-places';
import { useState, type ReactNode } from 'react';
import type { KeyBinding, ViewProps } from '../../ui/contract';
import { useKeys, useLoaded, useShell } from '../../ui/hooks';
import { Message, State } from '../../ui/kit';
import { useLiveSessions } from '../../ui/live-sessions';
import { sessionsOf } from '../../ui/sidebar-model';
import { guarded } from '../installers/actions';
import { SESSION_EVENTS, pickSession, readSessions, type SessionRow } from '../installers/session';
import { readCatalogClis, readPalette } from './catalog';
import { emptyCatalog } from './catalog-model';
import { CatalogPage } from './catalog-page';
import { useChatInsert, type IntoChat } from './from-chat';

/** The CLI whose catalog a plain terminal shows: the one picked, else the first; null for an agent's session. */
function useShellCli({ isTerminal }: SessionRow): { cli: string | null; keys: KeyBinding[] } {
  const { dialogs } = useShell();
  const clis = useLoaded('catalog-clis', readCatalogClis);
  const [picked, setPicked] = useState<string | null>(null);
  if (!isTerminal) return { cli: null, keys: [] };
  const all = clis.data ?? [];
  const cli = picked ?? all.at(0) ?? null;
  const change = async (): Promise<void> => {
    const id = await dialogs.pick({ title: 'CLI', choices: all.map((one) => ({ id: one, title: cliLabel(one) })) });
    if (id !== null) setPicked(id);
  };
  return { cli, keys: all.length > 1 ? [{ key: 'c', label: 'CLI', run: () => guarded(dialogs, 'Not changed', change) }] : [] };
}

interface OfSessionProps {
  readonly session: SessionRow;
  readonly focused: boolean;
  readonly changeSession: () => void;
  readonly chat: IntoChat | null;
}

function OfSession({ session, focused, changeSession, chat }: OfSessionProps): ReactNode {
  const { navigation } = useShell();
  const { cli, keys } = useShellCli(session);
  const { sessionId, isTerminal } = session;
  const catalog = useLoaded(`catalog:${sessionId}:${cli ?? ''}`, (link) => readPalette(link, { sessionId, isTerminal, cli, runtime: session.cli }), ['command-catalog-updated', 'agent-profiles-changed', 'agent-squads-changed']);
  // From the Chat, the installers' Insert goes back to it too.
  const back = chat ? { focusOn: { from: 'chat' } } : {};
  const own: KeyBinding[] = [...keys, { key: 'o', label: 'session', run: changeSession }, { key: 'p', label: 'installers', run: () => navigation.open('installers.list', { sessionId, ...back }) }];
  const none = !catalog.data;
  useKeys(focused && none, own);
  return <State of={catalog}>{(data) => (data ? <CatalogPage catalog={data} session={session} focused={focused} keys={own} chat={chat} /> : <Message text={emptyCatalog(null)} />)}</State>;
}

interface OfProjectProps {
  readonly rows: readonly SessionRow[];
  readonly wanted: string | undefined;
  readonly focused: boolean;
  readonly empty: string;
  readonly chatOf: (sessionId: string) => IntoChat | null;
}

function OfProject({ rows, wanted, focused, empty, chatOf }: OfProjectProps): ReactNode {
  const { dialogs } = useShell();
  const [asked, setAsked] = useState(wanted);
  const [shown, setShown] = useState<string>();
  const session = rows.find((row) => row.sessionId === asked) ?? rows.find((row) => row.sessionId === shown) ?? rows.find((row) => row.isRunning) ?? rows.at(0);
  // The one that came up stays: the list is read again in another order as sessions work, and keys type into this one.
  if (session && session.sessionId !== shown) setShown(session.sessionId);
  const change = async (): Promise<void> => {
    const picked = await pickSession(dialogs, rows);
    if (picked) setAsked(picked.sessionId);
  };
  if (!session) return <Message text={empty} />;
  return <OfSession key={session.sessionId} session={session} focused={focused} changeSession={() => guarded(dialogs, 'Not changed', change)} chat={chatOf(session.sessionId)} />;
}

/**
 * The session asked for, and those of its project: where the user filed one, else the project whose folder holds it.
 * The one asked for is among them whatever is known yet: else the keys would type into another.
 */
function useOwn(sessionId: string | undefined, projectId: string): (row: SessionRow) => boolean {
  const data = useLiveSessions();
  const filed = new Map(sessionsOf(data).map((session) => [session.sessionId, projectOf(session, data.projects)?.id]));
  return (row) => row.sessionId === sessionId || (projectId !== '' && (filed.get(row.sessionId) ?? row.projectId) === projectId);
}

/** A session of no project has its own catalog alone ('sessions.commands'): there is no project to pick another from. */
export function CatalogView({ target, focused }: ViewProps): ReactNode {
  const { sessionId, projectId = '' } = target;
  const isOwn = useOwn(sessionId, projectId);
  const chatOf = useChatInsert(target);
  const sessions = useLoaded(`catalog-sessions:${projectId || sessionId}`, readSessions, SESSION_EVENTS);
  const empty = projectId ? 'No sessions in this project.' : 'Its commands show once the session has saved a message.';
  return <State of={sessions}>{(rows) => <OfProject rows={rows.filter(isOwn)} wanted={sessionId} focused={focused} empty={empty} chatOf={chatOf} />}</State>;
}
