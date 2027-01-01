// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A project's note: note.md in its folder, made on first use, saved as it is written (note-draft.ts); and its brief. A
// save carries the version read, so a change made elsewhere meanwhile is not written over.
import type { ProjectFile } from '@axiboard/shared/remote/dto-files';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { fieldsOf } from '../../../../src/common/unknown-values';
import type { Dialogs, ViewProps } from '../../ui/contract';
import { useKeys, useLoaded, useShell, useUnsaved } from '../../ui/hooks';
import { Form, Message, State, TextField } from '../../ui/kit';
import { useLiveSessions } from '../../ui/live-sessions';
import type { Link } from '../../link/link';
import { act } from '../../ui/act';
import { attempt } from '../attempt';
import { projectOf } from '../../ui/target';
import { askWhich, NOTE_FILE, useNoteDraft } from './note-draft';

async function readNote(link: Link, projectId: string, root: string): Promise<ProjectFile> {
  const first = await link.request('read-project-file', root, NOTE_FILE);
  if (first.ok) return first;
  await act(link, 'create-project-file', projectId, NOTE_FILE);
  return act(link, 'read-project-file', root, NOTE_FILE);
}

const CLASH = 'The note changed on the computer: ctrl+s asks which of the two to keep.';

/**
 * Leaving saves first; what could not be saved is asked about by the shell. A save may take long: a second escape meanwhile
 * does not go back twice, and a view that was left by then closes nothing.
 */
function useLeaving(leave: () => Promise<boolean>): () => Promise<void> {
  const { navigation } = useShell();
  const here = useRef(true);
  const going = useRef(false);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);
  return async () => {
    if (going.current) return;
    going.current = true;
    await leave();
    going.current = false;
    if (here.current) navigation.close();
  };
}

function NotePage({ projectId, root, file, focused }: Readonly<{ projectId: string; root: string; file: ProjectFile; focused: boolean }>): ReactNode {
  const draft = useNoteDraft(projectId, root, file);
  const close = useLeaving(draft.leave);
  useKeys(focused, [
    { key: 'ctrl+s', label: 'save', run: draft.save },
    { key: 'escape', label: 'back', run: () => void close() },
  ]);
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text="Note (note.md)" />
      {draft.clash ? <Message text={CLASH} tone="warning" /> : null}
      <TextField value={draft.text} onChange={draft.type} focused={focused} multiline grow />
    </box>
  );
}

export function NoteView({ target, focused }: ViewProps): ReactNode {
  const projectId = projectOf(target);
  const project = useLiveSessions().projects.find((one) => one.id === projectId);
  const root = project?.root ?? '';
  const loaded = useLoaded(`note:${root}`, (link) => (root ? readNote(link, projectId, root) : Promise.resolve(null)));
  return <State of={loaded}>{(file) => (file ? <NotePage key={root} projectId={projectId} root={root} file={file} focused={focused} /> : <Message text="Loading…" />)}</State>;
}

export const BRIEF_FILE = 'CLAUDE.md';

/** The text on screen, held until it is saved: leaving with it asks first. */
function useDraft(file: ProjectFile, what: string) {
  const [text, setText] = useState(file.content ?? '');
  useUnsaved(text === (file.content ?? '') ? null : what);
  return { text, setText };
}

/**
 * Writes the brief, as the window saves it (a phone's save carries no version), over the version that was read. Says
 * whether the view must read it again.
 */
async function saveBrief(shell: { link: Link; dialogs: Dialogs }, projectId: string, text: string, version: string | undefined): Promise<boolean> {
  const answer = fieldsOf(await shell.link.computer('save-project-brief', projectId, text, version === undefined ? {} : { file: BRIEF_FILE, version }));
  if (answer['ok']) {
    shell.dialogs.notice('Saved');
    return true;
  }
  if (answer['code'] !== 'CHANGED') throw new Error(String(answer['error']));
  const picked = await askWhich(shell.dialogs, 'brief');
  if (picked === 'mine') return saveBrief(shell, projectId, text, String(answer['version']));
  return picked === 'theirs';
}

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
      if (await saveBrief({ link, dialogs }, projectId, text, file.version)) reload();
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
