// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A project's note: note.md in its folder, made on first use. A save carries the version read, so a change made
// elsewhere meanwhile is not written over.
import type { ProjectFile } from '@axiboard/shared/remote/dto-files';
import type { ReactNode } from 'react';
import type { ViewProps } from '../../ui/contract';
import { useLoaded, useShell } from '../../ui/hooks';
import { Form, Message, State, type FormValues } from '../../ui/kit';
import { useLiveSessions } from '../../ui/live-sessions';
import type { Link } from '../../link/link';
import { act } from '../../ui/act';
import { attempt } from '../attempt';

export const NOTE_FILE = 'note.md';

async function readNote(link: Link, projectId: string, root: string): Promise<ProjectFile> {
  const first = await link.request('read-project-file', root, NOTE_FILE);
  if (first.ok) return first;
  await act(link, 'create-project-file', projectId, NOTE_FILE);
  return act(link, 'read-project-file', root, NOTE_FILE);
}

function NoteForm({ root, file, focused, reload }: Readonly<{ root: string; file: ProjectFile; focused: boolean; reload: () => void }>): ReactNode {
  const { link, dialogs, navigation } = useShell();
  const save = async (values: FormValues): Promise<void> => {
    await attempt(dialogs, async () => {
      await act(link, 'save-project-file', root, NOTE_FILE, String(values['note']), ...(file.version ? ([file.version] as const) : ([] as const)));
      dialogs.notice('Saved');
    });
    reload();
  };
  return <Form key={file.version ?? ''} fields={[{ kind: 'text', id: 'note', label: 'Note (note.md)', value: file.content ?? '', multiline: true }]} focused={focused} onSubmit={(values) => void save(values)} onCancel={() => navigation.close()} />;
}

export function NoteView({ target, focused }: ViewProps): ReactNode {
  const projectId = target.projectId ?? '';
  const project = useLiveSessions().projects.find((one) => one.id === projectId);
  const root = project?.root ?? '';
  const loaded = useLoaded(`note:${root}`, (link) => (root ? readNote(link, projectId, root) : Promise.resolve(null)));
  return <State of={loaded}>{(file) => (file ? <NoteForm root={root} file={file} focused={focused} reload={loaded.reload} /> : <Message text="Loading…" />)}</State>;
}

export const BRIEF_FILE = 'CLAUDE.md';

function BriefForm({ projectId, file, focused, reload }: Readonly<{ projectId: string; file: ProjectFile; focused: boolean; reload: () => void }>): ReactNode {
  const { link, dialogs, navigation } = useShell();
  const save = async (values: FormValues): Promise<void> => {
    await attempt(dialogs, async () => {
      await act(link, 'save-project-brief', projectId, String(values['brief']));
      dialogs.notice('Saved');
    });
    reload();
  };
  return <Form key={file.version ?? ''} fields={[{ kind: 'text', id: 'brief', label: 'Brief (CLAUDE.md and AGENTS.md)', value: file.content ?? '', multiline: true }]} focused={focused} onSubmit={(values) => void save(values)} onCancel={() => navigation.close()} />;
}

/** The project's brief: what every session of it is told. The computer writes CLAUDE.md and AGENTS.md alike. */
export function BriefView({ target, focused }: ViewProps): ReactNode {
  const projectId = target.projectId ?? '';
  const root = useLiveSessions().projects.find((one) => one.id === projectId)?.root ?? '';
  const loaded = useLoaded(`brief:${root}`, (link) => (root ? link.request('read-project-file', root, BRIEF_FILE) : Promise.resolve(null)));
  return <State of={loaded}>{(file) => (file ? <BriefForm projectId={projectId} file={file} focused={focused} reload={loaded.reload} /> : <Message text="Loading…" />)}</State>;
}
