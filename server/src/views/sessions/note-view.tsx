// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A project's note: note.md in its folder, made on first use, saved as it is written (note-draft.ts); and its brief. A
// save carries the version read, so a change made elsewhere meanwhile is not written over.
import type { ProjectFile } from '@axiboard/shared/remote/dto-files';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { fieldsOf } from '../../../../src/common/unknown-values';
import type { Dialogs, ViewProps } from '../../ui/contract';
import { useKeys, useLoaded, useShell, useUnsaved } from '../../ui/hooks';
import { Message, State, TextField } from '../../ui/kit';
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

interface RootFileProps {
  readonly view: ViewProps;
  /** Tells what is read apart from the other file. */
  readonly kind: 'note' | 'brief';
  readonly read: (link: Link, projectId: string, root: string) => Promise<ProjectFile>;
  /** What draws the file once it is read. */
  readonly Page: (props: Readonly<{ projectId: string; root: string; file: ProjectFile; focused: boolean }>) => ReactNode;
}

/** A file of the project's own folder: read first, then drawn by `Page`. */
function RootFile({ view: { target, focused }, kind, read, Page }: RootFileProps): ReactNode {
  const projectId = projectOf(target);
  const root = useLiveSessions().projects.find((one) => one.id === projectId)?.root ?? '';
  const loaded = useLoaded(`${kind}:${root}`, (link) => (root ? read(link, projectId, root) : Promise.resolve(null)));
  return <State of={loaded}>{(file) => (file ? <Page key={root} projectId={projectId} root={root} file={file} focused={focused} /> : <Message text="Loading…" />)}</State>;
}

export function NoteView(view: ViewProps): ReactNode {
  return <RootFile view={view} kind="note" read={readNote} Page={NotePage} />;
}

export const BRIEF_FILE = 'CLAUDE.md';

/** The brief as it is on the computer, and the version the next save is held to. */
interface Brief {
  readonly content: string;
  readonly version: string | undefined;
}

const briefOf = (file: ProjectFile): Brief => ({ content: file.content ?? '', version: file.version });

/**
 * Writes the brief, as the window saves it (a phone's save carries no version), over the version that was read. Answers
 * the brief as it then is, 'theirs' to read the computer's, or null to keep editing.
 */
async function saveBrief(shell: { link: Link; dialogs: Dialogs }, projectId: string, text: string, version: string | undefined): Promise<Brief | 'theirs' | null> {
  const answer = fieldsOf(await shell.link.computer('save-project-brief', projectId, text, version === undefined ? {} : { file: BRIEF_FILE, version }));
  if (answer['ok']) {
    shell.dialogs.notice('Saved');
    // The computer may have put its block back: what is on disk is what is shown.
    return { content: typeof answer['content'] === 'string' ? answer['content'] : text, version: typeof answer['version'] === 'string' ? answer['version'] : version };
  }
  if (answer['code'] !== 'CHANGED') throw new Error(String(answer['error']));
  const picked = await askWhich(shell.dialogs, 'brief');
  if (picked === 'mine') return saveBrief(shell, projectId, text, String(answer['version']));
  return picked === 'theirs' ? picked : null;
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

/** The field stays the same one through a save, so that its cursor stays where it was. */
function BriefForm({ projectId, root, file, focused }: Readonly<{ projectId: string; root: string; file: ProjectFile; focused: boolean }>): ReactNode {
  const { link, dialogs, navigation } = useShell();
  const [base, setBase] = useState(() => briefOf(file));
  const [text, setText] = useState(base.content);
  useUnsaved(text === base.content ? null : 'the brief');
  const save = (): Promise<boolean> =>
    attempt(dialogs, async () => {
      const saved = await saveBrief({ link, dialogs }, projectId, text, base.version);
      if (saved === null) return;
      const now = saved === 'theirs' ? briefOf(await readBrief(link, root)) : saved;
      setBase(now);
      // What was typed since the save began stays.
      setText((typed) => (saved === 'theirs' || typed === text ? now.content : typed));
    });
  useKeys(focused, [
    { key: 'ctrl+s', label: 'save', run: () => void save() },
    { key: 'escape', label: 'cancel', run: () => navigation.close() },
  ]);
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text="Brief (CLAUDE.md and AGENTS.md)" />
      <TextField value={text} onChange={setText} focused={focused} multiline grow />
    </box>
  );
}

/** The project's brief: what every session of it is told. The computer writes CLAUDE.md and AGENTS.md alike. */
export function BriefView(view: ViewProps): ReactNode {
  return <RootFile view={view} kind="brief" read={(link, _projectId, root) => readBrief(link, root)} Page={BriefForm} />;
}
