// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is typed in a project's note and what note.md holds. It saves itself a second after the typing stops, as on the
// desktop, and follows what is written elsewhere without losing what is typed. A save carries the version read, so a
// change made elsewhere meanwhile is not written over: which of the two stays is then the user's to say.
import type { ProjectFile } from '@axiboard/shared/remote/dto-files';
import { useEffect, useRef, useState } from 'react';
import { fieldsOf } from '../../../../src/common/unknown-values';
import type { Link } from '../../link/link';
import type { Dialogs } from '../../ui/contract';
import { messageOf, useEngineEvent, useShell, useUnsaved } from '../../ui/hooks';
import { act } from '../../ui/act';

export const NOTE_FILE = 'note.md';
export const AUTOSAVE_MS = 1000;

interface Draft {
  /** The text note.md had when it was last read or written, and its version. */
  readonly base: string;
  readonly version: string | undefined;
  readonly text: string;
  /** It was changed elsewhere while this one has changes of its own: nothing saves until the user says which stays. */
  readonly clash: boolean;
}

const versionOf = (version: unknown): string | undefined => (typeof version === 'string' ? version : undefined);

const readAt = (file: ProjectFile): Draft => ({ base: file.content ?? '', version: file.version, text: file.content ?? '', clash: false });

/** A change made elsewhere meanwhile: which of the two stays is the user's to say. The first choice drops neither. */
export function askWhich(dialogs: Dialogs, what: 'note' | 'brief'): Promise<string | null> {
  return dialogs.pick({
    title: `The ${what} changed on the computer`,
    choices: [
      { id: 'stay', title: 'Keep editing' },
      { id: 'theirs', title: 'Take the computer’s', detail: 'Drops what you typed here' },
      { id: 'mine', title: 'Overwrite it', detail: 'Drops what changed on the computer' },
    ],
  });
}

interface Holder {
  readonly link: Link;
  readonly dialogs: Dialogs;
  readonly root: string;
  readonly get: () => Draft;
  readonly put: (part: Partial<Draft>) => void;
}

const read = (link: Link, root: string): Promise<ProjectFile> => act(link, 'read-project-file', root, NOTE_FILE);

/** What was written elsewhere: taken when nothing was typed since, else held for the user to say. */
async function follow({ link, root, get, put }: Holder): Promise<void> {
  const file = await read(link, root);
  const { base, version, text } = get();
  const content = file.content ?? '';
  if (file.version === version) return;
  // What is there again, or is what is typed here, is no clash any more.
  if (content === base || content === text) put({ base: content, version: file.version, clash: false });
  else if (text === base) put(readAt(file));
  else put({ clash: true });
}

/** Writes over the version given. A clash is asked about only for a save the user asked for; true once it is written. */
async function write(holder: Holder, asked: boolean, version = holder.get().version): Promise<boolean> {
  const { link, dialogs, root, put, get } = holder;
  const { text } = get();
  const answer = fieldsOf(await link.request('save-project-file', root, NOTE_FILE, text, ...(version ? ([version] as const) : ([] as const))));
  if (answer['ok']) {
    put({ base: text, version: versionOf(answer['version']), clash: false });
    return true;
  }
  if (answer['code'] !== 'CHANGED') throw new Error(String(answer['error']));
  put({ clash: true });
  if (!asked) return false;
  const picked = await askWhich(dialogs, 'note');
  if (picked === 'mine') return write(holder, asked, versionOf(answer['version']));
  if (picked === 'theirs') put(readAt(await read(link, root)));
  return false;
}

interface NoteDraft extends Draft {
  readonly type: (text: string) => void;
  readonly save: () => void;
  /** Saves what is typed, if it can with no question, and says whether nothing is left to save. */
  readonly leave: () => Promise<boolean>;
}

/** The draft kept in a ref, which an answer that comes late reads, and drawn again at each change. */
function useHeld(file: ProjectFile, root: string): Holder & { readonly draft: Draft } {
  const { link, dialogs } = useShell();
  const [draft, setDraft] = useState(() => readAt(file));
  const now = useRef(draft);
  const put = (part: Partial<Draft>): void => {
    now.current = { ...now.current, ...part };
    setDraft(now.current);
  };
  return { link, dialogs, root, draft, get: () => now.current, put };
}

/** One write or read at a time, in turn: a save never runs on the version another one is about to change. */
function useTurns(dialogs: Dialogs) {
  const last = useRef<Promise<unknown>>(Promise.resolve());
  return <T>(work: () => Promise<T>, failed: T): Promise<T> => {
    const next = last.current.then(work).catch((error: unknown) => {
      dialogs.notice(messageOf(error), 'error');
      return failed;
    });
    last.current = next;
    return next;
  };
}

export function useNoteDraft(projectId: string, root: string, file: ProjectFile): NoteDraft {
  const holder = useHeld(file, root);
  const { draft, get, put, dialogs } = holder;
  const inTurn = useTurns(dialogs);
  const dirty = draft.text !== draft.base;
  const saved = useUnsaved(dirty ? 'the note' : null);
  const flush = (): Promise<boolean> => inTurn(() => (get().text === get().base ? Promise.resolve(true) : write(holder, false)), false);
  const latest = useRef(flush);
  latest.current = flush;
  useEffect(() => {
    if (!dirty || draft.clash) return undefined;
    const timer = setTimeout(() => void latest.current(), AUTOSAVE_MS);
    return () => clearTimeout(timer);
  }, [draft.text, draft.clash, dirty]);
  useEngineEvent(({ event, args }) => {
    if (event === 'project-note-changed' && args[0] === projectId) void inTurn(() => follow(holder), undefined);
  });
  const save = async (): Promise<void> => {
    if (await inTurn(() => write(holder, true), false)) dialogs.notice('Saved');
  };
  const leave = async (): Promise<boolean> => {
    const done = !get().clash && (await flush());
    if (done) saved();
    return done;
  };
  return { ...draft, type: (text) => put({ text }), save: () => void save(), leave };
}
