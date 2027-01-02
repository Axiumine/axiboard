// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The text not saved yet, kept by the engine in <data>/drafts as the desktop keeps it (src/main/file-drafts.ts): written
// a moment after the typing stops, dropped once the file has the same text, and followed when another window changes it.
// Another window's change is taken only while nothing of this one waits: else it is held, nothing is written over it,
// and the user says which of the two stays.
import { DRAFT_DELAY_MS, DRAFT_MAX_WAIT_MS } from '@axiboard/shared/editor-text';
import { isList, isRecord } from '@axiboard/shared/is-record';
import type { Link } from '../../link/link';
import { messageOf } from '../../ui/hooks';
import { withLf } from '../../ui/line-endings';

export interface Draft {
  /** The unsaved text, with the file's own line endings. */
  readonly content: string;
  /** The file's text the edits started from. */
  readonly base: string;
  /** The user picked the kind of line end the content has, and no save has written it. */
  readonly eolChosen?: true | undefined;
}

const draftFrom = (given: unknown): Draft | null => {
  const { content, base, eolChosen } = isRecord(given) ? given : {};
  if (typeof content !== 'string' || typeof base !== 'string') return null;
  return { content, base, ...(eolChosen === true ? { eolChosen } : {}) };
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
  /** Another window's change that waits for the user to say which stays; null once none does. */
  readonly clashed: (theirs: Heard | null) => void;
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
  /** A 'draft-changed' of the engine: null for another file's, for one this keeper made, and for one not to take now. */
  readonly heard: (change: unknown) => Heard | null;
  /** Which of the two stays after a clash; answers the other window's change, to be taken, when it is theirs. */
  readonly answer: (keep: 'mine' | 'theirs') => Heard | null;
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
  /** Writes the engine has not answered yet. */
  flying: number;
  /** The text the other windows have of this one, as last written or heard; null before either. */
  shared: string | null;
  /** What this window wrote last, while it is unsaved and no other window's change was taken since. */
  mine: string | null;
  clash: Heard | null;
}

function told(state: State, content: string): void {
  state.sent = [...state.sent, content].slice(-MOST_SENT);
}

/** `over` says which text of the others a write or a removal was made on: they can tell one that did not see theirs. */
function drop({ link, path }: KeeperDeps, state: State, content: string): void {
  if (!state.stored) return;
  const sent = { content, over: state.shared };
  state.stored = false;
  state.known = null;
  state.shared = content;
  told(state, content);
  // A draft that cannot be removed stays listed.
  link.computer('draft-remove', path, sent).catch(() => undefined);
}

function write({ link, path, failed }: KeeperDeps, state: State, { content, base, eolChosen }: Draft): void {
  const before = { shared: state.shared, mine: state.mine };
  const kept = { content, base, ...(eolChosen ? { eolChosen } : {}) };
  const sent = { ...kept, over: state.shared ?? base };
  state.stored = true;
  state.known = kept;
  state.shared = content;
  state.mine = content;
  told(state, content);
  state.flying += 1;
  const refused = (why: string): void => {
    state.known = null;
    // What was not written is with nobody else.
    if (state.shared === content) Object.assign(state, before);
    failed(why);
  };
  link.computer('draft-set', path, sent).then(
    (answer) => {
      state.flying -= 1;
      if (isRecord(answer) && answer['ok'] === true) failed(null);
      else refused(isRecord(answer) ? String(answer['error']) : 'unknown error');
    },
    (error: unknown) => {
      state.flying -= 1;
      refused(messageOf(error));
    },
  );
}

/** Whether the engine has this draft as it is. */
const isKept = (held: Draft, known: Draft | null): boolean => known !== null && held.content === known.content && held.base === known.base && held.eolChosen === known.eolChosen;

function flush(deps: KeeperDeps, state: State): void {
  clearTimeout(state.timer);
  state.due = 0;
  // While a clash waits, nothing is written over the other window's text.
  if (state.gone || state.clash) return;
  const held = deps.read();
  if (!held.dirty) {
    state.mine = null;
    drop(deps, state, held.base);
    deps.failed(null);
  } else if (!isKept(held, state.known)) write(deps, state, held);
}

const same = (one: string, other: string): boolean => withLf(one) === withLf(other);

/** Whether something of this window waits: a write on its way, or typing the others do not have. */
function waits(state: State, held: Held): boolean {
  if (state.flying > 0) return true;
  if (!held.dirty && !state.stored) return false;
  return state.shared === null ? held.dirty : !same(held.content, state.shared);
}

/** Whether the other window's change was made with no sight of what this one wrote last. */
const unseen = ({ mine }: State, over: unknown): boolean => mine !== null && over !== undefined && !(typeof over === 'string' && same(over, mine));

function settle(deps: KeeperDeps, state: State, clash: Heard | null): void {
  state.clash = clash;
  deps.clashed(clash);
}

interface Change {
  readonly theirs: Heard;
  readonly base: unknown;
  /** The text it was made on. */
  readonly over: unknown;
}

function follow(deps: KeeperDeps, state: State, theirs: Heard): Heard {
  state.shared = theirs.content;
  state.mine = null;
  settle(deps, state, null);
  return theirs;
}

/**
 * Nothing of this window goes: an unsaved text is held until the user says which stays. One saved, or let go, over
 * there leaves the text here, whose copy is written again: a file that changed is asked about as any change on disk
 * (use-disk.ts).
 */
function hold(deps: KeeperDeps, state: State, theirs: Heard): null {
  if (theirs.dirty) {
    settle(deps, state, theirs);
    return null;
  }
  state.known = null;
  settle(deps, state, null);
  flush(deps, state);
  return null;
}

/** Takes a change of the other window, or holds it: what is to be put in the text. */
function meet(deps: KeeperDeps, state: State, { theirs, base, over }: Change): Heard | null {
  const held = deps.read();
  const busy = !same(held.content, theirs.content) && (state.clash !== null || waits(state, held) || unseen(state, over));
  clearTimeout(state.timer);
  state.due = 0;
  state.stored = theirs.dirty;
  state.known = theirs.dirty ? { content: theirs.content, base: typeof base === 'string' ? base : '' } : null;
  return busy ? hold(deps, state, theirs) : follow(deps, state, theirs);
}

function heard(deps: KeeperDeps, state: State, change: unknown): Heard | null {
  const { filePath, state: kind, content, base, over } = isRecord(change) ? change : {};
  if (filePath !== deps.path || typeof content !== 'string') return null;
  const own = state.sent.indexOf(content);
  if (own >= 0) {
    state.sent = state.sent.toSpliced(own, 1);
    return null;
  }
  return meet(deps, state, { theirs: { content, dirty: kind === 'dirty' }, base, over });
}

/** Either way the text that stays is written, so that every window has it. */
function answer(deps: KeeperDeps, state: State, keep: 'mine' | 'theirs'): Heard | null {
  const theirs = state.clash;
  if (!theirs) return null;
  settle(deps, state, null);
  state.shared = theirs.content;
  state.mine = null;
  state.stored = true;
  state.known = null;
  if (keep === 'theirs') return theirs;
  flush(deps, state);
  return null;
}

/** The edits are let go. A text of the other window that waits is theirs: its draft stays. */
function discard(deps: KeeperDeps, state: State): void {
  clearTimeout(state.timer);
  state.due = 0;
  state.gone = true;
  if (state.clash) {
    state.stored = false;
    settle(deps, state, null);
  }
  drop(deps, state, deps.read().base);
}

function stateOf(stored: Draft | null): State {
  return { known: stored, stored: stored !== null, gone: false, sent: [], timer: undefined, due: 0, flying: 0, shared: stored?.content ?? null, mine: null, clash: null };
}

export function createKeeper(deps: KeeperDeps): Keeper {
  const state = stateOf(deps.stored);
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
    discard: () => discard(deps, state),
    heard: (change) => heard(deps, state, change),
    answer: (keep) => answer(deps, state, keep),
  };
}
