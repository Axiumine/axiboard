// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The notes over the Plan and Todos tabs, with the desktop's words: a plan that could not be moved yet (Retry), the
// sessions that still write the old files, the undo of the last deletion; and the way to the backup folder.
import { sessionTitle } from '@axiboard/shared/session-rows';
import type { ProjectPlan, Session } from '@axiboard/shared/remote/dto';
import { dirname, join } from 'node:path';
import type { ReactNode } from 'react';
import { useCopy } from '../../ui/clipboard';
import type { KeyBinding } from '../../ui/contract';
import { useShell } from '../../ui/hooks';
import { plainText } from '../../ui/plain-text';
import { Message } from '../../ui/state';
import { useStore } from '../../ui/store';
import { attempt } from '../attempt';
import type { PlanPart } from './model';
import { deletedKey, dropWriters, notesOf, setDeleted, type Deleted, type Writer } from './notes';
import type { Apply } from './use-plan';

const BACKUP = '.axiboard-backup';
const NOT_MOVED = 'Axiboard could not move this plan into its database yet, so it shows plan-tracker.md and todos.md as they are, read only.';

interface Said {
  readonly writers: readonly Writer[];
  readonly deleted: Deleted | null;
}

export function useSaid(projectId: string, part: PlanPart): Said {
  const { link } = useShell();
  const notes = useStore(notesOf(link));
  return { writers: notes.writers[projectId] ?? [], deleted: notes.deleted[deletedKey(projectId, part)] ?? null };
}

/** The folder with the old plan files and the exports: shown, copied, or opened in Files. */
function useBackup(projectId: string): (data: ProjectPlan) => Promise<void> {
  const { link, dialogs, navigation } = useShell();
  const copy = useCopy();
  return async (data) => {
    const root = dirname(data.planPath);
    if (!(await link.request('list-project-directory', root, BACKUP)).ok) {
      dialogs.notice('This project has no backup of its plan files.');
      return;
    }
    const path = join(root, BACKUP);
    const picked = await dialogs.pick({
      title: 'Open the backup folder',
      choices: [
        { id: 'open', title: 'Open it in Files', detail: path },
        { id: 'copy', title: 'Copy the path', detail: path },
      ],
    });
    if (picked === 'open') navigation.open('files.tree', { projectId, folder: root, focusOn: { path: BACKUP } });
    if (picked === 'copy') copy(path);
  };
}

interface Asked {
  readonly projectId: string;
  readonly part: PlanPart;
  readonly data: ProjectPlan | undefined;
  readonly apply: Apply;
  readonly reload: () => void;
}

export function useBannerKeys({ projectId, part, data, apply, reload }: Asked): KeyBinding[] {
  const { link, dialogs } = useShell();
  const { writers, deleted } = useSaid(projectId, part);
  const backup = useBackup(projectId);
  const notes = notesOf(link);
  const key = deletedKey(projectId, part);
  const retry = async (): Promise<void> => {
    const answer = await link.computer('retry-plan-migration', projectId);
    if (!answer?.ok) dialogs.notice(plainText(answer?.error ?? 'The plan could not be moved'), 'error');
    reload();
  };
  const undo = (entry: Deleted) => (): void => {
    setDeleted(notes, key, null);
    void apply({ op: 'restore', id: entry.id });
  };
  const dismiss = deleted ? (): void => setDeleted(notes, key, null) : (): void => dropWriters(notes, projectId);
  const keys: KeyBinding[] = [];
  if (data) keys.push({ key: 'shift+b', label: 'backup folder', run: () => void attempt(dialogs, () => backup(data)) });
  if (data?.store === 'files') keys.push({ key: 'shift+r', label: 'retry the move', run: () => void attempt(dialogs, retry) });
  if (deleted) keys.push({ key: 'u', label: 'undo', run: undo(deleted) });
  if (deleted ?? writers[0]) keys.push({ key: 'escape', label: 'dismiss', run: dismiss });
  return keys;
}

function writerText(writers: readonly Writer[], known: ReadonlyMap<string, Session>): string {
  const named = writers.map(({ file, sessionId }) => {
    const session = known.get(sessionId ?? '');
    return `${session ? sessionTitle(session) : 'A session'} still writes ${file}.`;
  });
  return `${plainText(named.join(' '))} Axiboard reads it into the plan; restart the session so it gets the new rules and uses the plan tools.`;
}

export function Banners({ data, said, known }: Readonly<{ data: ProjectPlan; said: Said; known: ReadonlyMap<string, Session> }>): ReactNode {
  const why = data.migrationError ? ` ${plainText(data.migrationError)}` : '';
  return (
    <>
      {data.store === 'files' ? <Message text={`${NOT_MOVED}${why}`} tone="warning" /> : null}
      {said.writers.length ? <Message text={writerText(said.writers, known)} tone="warning" /> : null}
      {said.deleted ? <Message text={`Deleted "${plainText(said.deleted.text)}". u undoes it.`} /> : null}
    </>
  );
}
