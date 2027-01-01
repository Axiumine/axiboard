// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The text not saved yet, kept by the engine in <data>/drafts as the desktop keeps it (src/main/file-drafts.ts): written
// a moment after the typing stops, dropped once the file has the same text, and followed when another window changes it.
import { DRAFT_DELAY_MS, DRAFT_MAX_WAIT_MS } from '@axiboard/shared/editor-text';
import { isList, isRecord } from '@axiboard/shared/is-record';
import type { Link } from '../../link/link';
import { messageOf } from '../../ui/hooks';

export interface Draft {
  /** The unsaved text, with the file's own line endings. */
  readonly content: string;
  /** The file's text the edits started from. */
  readonly base: string;
}

const draftFrom = (given: unknown): Draft | null => {
  const { content, base } = isRecord(given) ? given : {};
  return typeof content === 'string' && typeof base === 'string' ? { content, base } : null;
};

export const readDraft = async (link: Link, path: string): Promise<Draft | null> => draftFrom(await link.computer('draft-get', path));

export interface DraftEntry {
  readonly filePath: string;
  /** Whether its file is there. */
  readonly exists: boolean;
  /** The file does not answer now, which is not to say it is gone. */
  readonly unreachable: boolean;
}

/** What a list of them says of a draft's file, in the desktop's words. */
export function draftNote({ exists, unreachable }: DraftEntry): string {
  if (unreachable) return 'Cannot be reached now · changes kept';
  return exists ? '' : 'File not found · changes kept';
}

/** The files with unsaved changes. */
export async function listDrafts(link: Link): Promise<DraftEntry[]> {
  const given: unknown = await link.computer('list-drafts');
  return (isList(given) ? given : []).flatMap((one) => {
    const { filePath, exists, unreachable } = isRecord(one) ? one : {};
    return typeof filePath === 'string' ? [{ filePath, exists: exists === true, unreachable: unreachable === true }] : [];
  });
}

/** What the editor holds now. */
export interface Held extends Draft {
  /** Whether it differs from what the file has. */
  readonly dirty: boolean;
}

interface KeeperDeps {
  readonly link: Link;
  readonly path: string;
  readonly read: () => Held;
  /** With why the draft could not be written; null once it is again. */
  readonly failed: (why: string | null) => void;
  /** The draft of the file that is there already. */
  readonly stored: Draft | null;
}

/** What another window did to the draft: the text the file or the draft has now, and whether it is unsaved. */
export interface Heard {
  readonly content: string;
  readonly dirty: boolean;
}

export interface Keeper {
  /** The text changed: it is written a moment later. */
  readonly note: () => void;
  /** Writes, or drops, now. */
  readonly flush: () => void;
  /** The user lets the edits go: the draft goes, and is not written again until something more is typed. */
  readonly discard: () => void;
  /** A 'draft-changed' of the engine: null for another file's, or for one this keeper made. */
  readonly heard: (change: unknown) => Heard | null;
}

/** The most echoes of its own writes a keeper remembers. */
const MOST_SENT = 20;

interface State {
  /** The draft as the engine has it. */
  known: Draft | null;
  stored: boolean;
  /** The edits were let go: nothing is written until something more is typed. */
  gone: boolean;
  /** What this keeper wrote, until the engine tells of it. */
  sent: string[];
  timer: ReturnType<typeof setTimeout> | undefined;
  /** When the waiting write must happen, at the latest; 0 with none. */
  due: number;
}

function told(state: State, content: string): void {
  state.sent = [...state.sent, content].slice(-MOST_SENT);
}

function drop({ link, path }: KeeperDeps, state: State, content: string): void {
  if (!state.stored) return;
  state.stored = false;
  state.known = null;
  told(state, content);
  // A draft that cannot be removed stays listed.
  link.computer('draft-remove', path, { content }).catch(() => undefined);
}

function write({ link, path, failed }: KeeperDeps, state: State, { content, base }: Draft): void {
  state.stored = true;
  state.known = { content, base };
  told(state, content);
  const refused = (why: string): void => {
    state.known = null;
    failed(why);
  };
  link.computer('draft-set', path, { content, base }).then(
    (answer) => {
      if (isRecord(answer) && answer['ok'] === true) failed(null);
      else refused(isRecord(answer) ? String(answer['error']) : 'unknown error');
    },
    (error: unknown) => refused(messageOf(error)),
  );
}

function flush(deps: KeeperDeps, state: State): void {
  clearTimeout(state.timer);
  state.due = 0;
  if (state.gone) return;
  const held = deps.read();
  if (!held.dirty) {
    drop(deps, state, held.base);
    deps.failed(null);
  } else if (held.content !== state.known?.content || held.base !== state.known.base) write(deps, state, held);
}

function heard(deps: KeeperDeps, state: State, change: unknown): Heard | null {
  const { filePath, state: kind, content, base } = isRecord(change) ? change : {};
  if (filePath !== deps.path || typeof content !== 'string') return null;
  const own = state.sent.indexOf(content);
  if (own >= 0) {
    state.sent = state.sent.toSpliced(own, 1);
    return null;
  }
  clearTimeout(state.timer);
  state.due = 0;
  const dirty = kind === 'dirty';
  state.stored = dirty;
  state.known = dirty ? { content, base: typeof base === 'string' ? base : '' } : null;
  return { content, dirty };
}

export function createKeeper(deps: KeeperDeps): Keeper {
  const state: State = { known: deps.stored, stored: deps.stored !== null, gone: false, sent: [], timer: undefined, due: 0 };
  const now = (): void => flush(deps, state);
  const later = (): void => {
    try {
      now();
    } catch (error) {
      deps.failed(messageOf(error));
    }
  };
  return {
    note: () => {
      clearTimeout(state.timer);
      state.gone = false;
      state.due ||= Date.now() + DRAFT_MAX_WAIT_MS;
      state.timer = setTimeout(later, Math.max(0, Math.min(DRAFT_DELAY_MS, state.due - Date.now())));
    },
    flush: now,
    discard: () => {
      clearTimeout(state.timer);
      state.due = 0;
      state.gone = true;
      drop(deps, state, deps.read().base);
    },
    heard: (change) => heard(deps, state, change),
  };
}
