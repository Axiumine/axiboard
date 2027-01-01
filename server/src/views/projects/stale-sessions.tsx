// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Under the files of Preload, as on the desktop: a local.sh changed, and the running sessions that load it keep the
// environment they started with. Each can be restarted; nothing restarts by itself. "s" picks one.
import { staleList } from '@axiboard/shared/overview/widgets/preload';
import { cleanDisplayName } from '@axiboard/shared/session-rows';
import type { ReactNode } from 'react';
import { attempt } from '../../ui/attempt';
import { useBusy } from '../attempt';
import { useKeys, useShell } from '../../ui/hooks';
import { plainText } from '../../ui/plain-text';
import { Message } from '../../ui/state';
import { restartSession } from '../overview/restart';
import { useSources } from '../overview/use-sources';

const SOURCES = ['restart'] as const;
/** The names listed under the files; the others are counted, and picked all the same. */
const LISTED = 3;

const QUESTION = 'Restart this session? It stops now, with whatever it is doing, and is resumed with the new local.sh.';

/** A title is what a session or a transcript wrote. */
const named = (title: string): string => plainText(cleanDisplayName(title)) || 'New session';

export function StaleSessions({ projectId, focused }: Readonly<{ projectId: string; focused: boolean }>): ReactNode {
  const shell = useShell();
  const { answers, store } = useSources(projectId, SOURCES);
  const { sessions, notes } = staleList(answers);
  // One restart at a time: a session that is stopping still reads as running.
  const { run } = useBusy();
  const restart = async (): Promise<void> => {
    const choices = sessions.map(({ sessionId, title, folder }) => ({ id: sessionId, title: named(title), detail: plainText(folder) }));
    const picked = await shell.dialogs.pick({ title: 'Restart which session?', choices });
    if (picked === null || !(await shell.dialogs.confirm({ title: 'Restart session', text: QUESTION, yes: 'Restart', danger: true }))) return;
    // The question has said it may be working: it is not asked again.
    await attempt(shell.dialogs, () => restartSession(shell, { id: picked, busy: true }));
    await store.readAgain(SOURCES);
  };
  useKeys(focused && sessions.length > 0, [{ key: 's', label: 'restart a session', run: () => void run(restart) }]);
  if (!sessions.length && !notes.length) return null;
  const more = sessions.length - LISTED;
  return (
    <box flexDirection="column" flexShrink={0}>
      {sessions.length ? <Message text="local.sh changed. These running sessions still have the environment they started with (s restarts one):" tone="warning" /> : null}
      {sessions.slice(0, LISTED).map(({ sessionId, title }) => (
        <Message key={sessionId} text={`• ${named(title)}`} tone="text" />
      ))}
      {more > 0 ? <Message text={`+ ${more} more`} /> : null}
      {notes.map((note) => (
        <Message key={note} text={note} />
      ))}
    </box>
  );
}
