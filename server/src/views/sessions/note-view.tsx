// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A project's note, note.md in its folder, made on first use, and its brief. A save carries the version read, so a change
// made elsewhere meanwhile is not written over.
import type { ProjectFile } from '@axiboard/shared/remote/dto-files';
import { useState, type ReactNode } from 'react';
import { fieldsOf } from '../../../../src/common/unknown-values';
import type { Dialogs, ViewProps } from '../../ui/contract';
import { useLoaded, useShell, useUnsaved } from '../../ui/hooks';
import { Form, Message, State } from '../../ui/kit';
import { useLiveSessions } from '../../ui/live-sessions';
import type { Link } from '../../link/link';
import { act } from '../../ui/act';
import { attempt } from '../attempt';
import { projectOf } from '../../ui/target';

export const NOTE_FILE = 'note.md';

async function readNote(link: Link, projectId: string, root: string): Promise<ProjectFile> {
  const first = await link.request('read-project-file', root, NOTE_FILE);
  if (first.ok) return first;
  await act(link, 'create-project-file', projectId, NOTE_FILE);
  return act(link, 'read-project-file', root, NOTE_FILE);
}

interface Draft {
  readonly root: string;
  readonly text: string;
}

/** A change made elsewhere meanwhile: which of the two stays is the user's to say. The first choice drops neither. */
function askWhich(dialogs: Dialogs, what: string): Promise<string | null> {
  return dialogs.pick({
    title: `The ${what} changed on the computer`,
    choices: [
      { id: 'stay', title: 'Keep editing' },
      { id: 'theirs', title: 'Take the computer’s', detail: 'Drops what you typed here' },
      { id: 'mine', title: 'Overwrite it', detail: 'Drops what changed on the computer' },
    ],
  });
}

interface Saving {
  readonly what: 'note' | 'brief';
  /** Writes over the file only while it has `version`; over whatever it has with none. */
  readonly write: (version: string | undefined) => Promise<unknown>;
}

/** Writes over the version that was read. Says whether the view must read it again. */
async function saveOver(dialogs: Dialogs, saving: Saving, version: string | undefined): Promise<boolean> {
  const answer = fieldsOf(await saving.write(version));
  if (answer['ok']) {
    dialogs.notice('Saved');
    return true;
  }
  if (answer['code'] !== 'CHANGED') throw new Error(String(answer['error']));
  const picked = await askWhich(dialogs, saving.what);
  if (picked === 'mine') return saveOver(dialogs, saving, String(answer['version']));
  return picked === 'theirs';
}

/** note.md, as a phone saves it. */
const noteSaving = (link: Link, { root, text }: Draft): Saving => ({ what: 'note', write: (version) => link.request('save-project-file', root, NOTE_FILE, text, ...(version ? ([version] as const) : ([] as const))) });

/** The text on screen, held until it is saved: leaving with it asks first. */
function useDraft(file: ProjectFile, what: string) {
  const [text, setText] = useState(file.content ?? '');
  useUnsaved(text === (file.content ?? '') ? null : what);
  return { text, setText };
}

function NoteForm({ root, file, focused, reload }: Readonly<{ root: string; file: ProjectFile; focused: boolean; reload: () => void }>): ReactNode {
  const { link, dialogs, navigation } = useShell();
  const { text, setText } = useDraft(file, 'the note');
  const save = (): Promise<boolean> =>
    attempt(dialogs, async () => {
      if (await saveOver(dialogs, noteSaving(link, { root, text }), file.version)) reload();
    });
  return <Form fields={[{ kind: 'text', id: 'note', label: 'Note (note.md)', value: file.content ?? '', multiline: true }]} focused={focused} onChange={(values) => setText(String(values['note']))} onSubmit={() => void save()} onCancel={() => navigation.close()} />;
}

export function NoteView({ target, focused }: ViewProps): ReactNode {
  const projectId = projectOf(target);
  const project = useLiveSessions().projects.find((one) => one.id === projectId);
  const root = project?.root ?? '';
  const loaded = useLoaded(`note:${root}`, (link) => (root ? readNote(link, projectId, root) : Promise.resolve(null)));
  return <State of={loaded}>{(file) => (file ? <NoteForm key={file.version ?? ''} root={root} file={file} focused={focused} reload={loaded.reload} /> : <Message text="Loading…" />)}</State>;
}

export const BRIEF_FILE = 'CLAUDE.md';

/** The brief, as the window saves it: a phone's save carries no version. */
const briefSaving = (link: Link, projectId: string, text: string): Saving => ({ what: 'brief', write: (version) => link.computer('save-project-brief', projectId, text, version === undefined ? {} : { file: BRIEF_FILE, version }) });

/**
 * The brief as read. One that is not there is an empty form, whose save makes it but writes over none that came
 * meanwhile. One that is there and cannot be read is said: an empty form would be saved over it.
 */
async function readBrief(link: Link, root: string): Promise<ProjectFile> {
  const file = await link.request('read-project-file', root, BRIEF_FILE);
  if (file.ok) return file;
  if (file.code !== 'ENOENT') throw new Error(file.error);
  return { ok: true, content: '', version: '' };
}

function BriefForm({ projectId, file, focused, reload }: Readonly<{ projectId: string; file: ProjectFile; focused: boolean; reload: () => void }>): ReactNode {
  const { link, dialogs, navigation } = useShell();
  const { text, setText } = useDraft(file, 'the brief');
  const save = (): Promise<boolean> =>
    attempt(dialogs, async () => {
      if (await saveOver(dialogs, briefSaving(link, projectId, text), file.version)) reload();
    });
  return <Form fields={[{ kind: 'text', id: 'brief', label: 'Brief (CLAUDE.md and AGENTS.md)', value: file.content ?? '', multiline: true }]} focused={focused} onChange={(values) => setText(String(values['brief']))} onSubmit={() => void save()} onCancel={() => navigation.close()} />;
}

/** The project's brief: what every session of it is told. The computer writes CLAUDE.md and AGENTS.md alike. */
export function BriefView({ target, focused }: ViewProps): ReactNode {
  const projectId = projectOf(target);
  const root = useLiveSessions().projects.find((one) => one.id === projectId)?.root ?? '';
  const loaded = useLoaded(`brief:${root}`, (link) => (root ? readBrief(link, root) : Promise.resolve(null)));
  return <State of={loaded}>{(file) => (file ? <BriefForm key={file.version ?? ''} projectId={projectId} file={file} focused={focused} reload={loaded.reload} /> : <Message text="Loading…" />)}</State>;
}
