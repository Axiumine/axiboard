// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Suggestions while typing and on a key, as the desktop's editor: the words of the file at once, the language server's
// items when they come, merged. An answer for a text that moved on is dropped. Nothing here holds the typing.
import { fileLanguage } from '@axiboard/shared/code-languages';
import { isList, isRecord } from '@axiboard/shared/is-record';
import { positionAt } from '@axiboard/shared/text-edits';
import type { TextareaRenderable } from '@opentui/core';
import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import type { Caret } from './code-caret';
import { accept, isWordChar, matching, merged, serverItems, wordItems, wordStartAt, type Item, type Offer } from './code-completion';
import type { Joined } from './code-server';
import { applyDoc, docOf, withBox } from './editor-doc';

interface List {
  readonly items: readonly Item[];
  readonly wordStart: number;
  readonly incomplete: boolean;
  /** Asked with the key: it stays for an empty word. */
  readonly asked: boolean;
}

interface CompletingOn {
  readonly area: RefObject<TextareaRenderable | null>;
  readonly caret: Caret;
  readonly path: string;
  readonly joined: Joined | null;
  readonly flush: (text: string) => void;
}

export interface Completion {
  /** What matches now; empty while there is no list. */
  readonly items: readonly Item[];
  readonly selected: number;
  readonly ask: () => void;
  readonly close: () => void;
  readonly move: (by: number) => void;
  /** Takes the chosen one; false when the text moved on since the list was drawn: the key is then the text's. */
  readonly take: () => boolean;
}

/** The one chosen, and the text up to the cursor it was chosen for. */
interface Chosen {
  readonly index: number;
  readonly at: string;
}

const NOTHING: Offer = { items: [], incomplete: false };

const triggersOf = (joined: Joined | null): readonly unknown[] => {
  const provider: unknown = joined?.client.capabilities()['completionProvider'];
  const list = isRecord(provider) ? provider['triggerCharacters'] : [];
  return isList(list) ? list : [];
};

/** What the server suggests; nothing when there is none or it does not answer. */
async function fromServer(joined: Joined | null, caret: Caret): Promise<Offer> {
  if (!joined?.client.capabilities()['completionProvider']) return NOTHING;
  const { text, cursor, typed } = caret;
  const trigger = triggersOf(joined).includes(typed);
  const context = trigger ? { triggerKind: 2, triggerCharacter: typed } : { triggerKind: 1 };
  try {
    const answer = await joined.client.request('textDocument/completion', { textDocument: { uri: joined.uri }, position: positionAt(text, cursor), context });
    return serverItems(answer, text, cursor);
  } catch {
    return NOTHING;
  }
}

/** Whether the cursor is still in the word the question was about, with the text before it as it was. */
const stillThere = (was: Caret, now: Caret, wordStart: number): boolean => wordStartAt(now.text, now.cursor) === wordStart && now.text.slice(0, wordStart) === was.text.slice(0, wordStart);

/** Reads the suggestions for the caret: the words first, then what the server adds. */
function useAsking(on: CompletingOn, set: (list: List | null) => void) {
  const latest = useRef(on);
  latest.current = on;
  const turn = useRef(0);
  const drop = (): void => {
    turn.current += 1;
    set(null);
  };
  const ask = (asked: boolean): void => {
    const { caret, joined, flush } = latest.current;
    turn.current += 1;
    const mine = turn.current;
    const wordStart = wordStartAt(caret.text, caret.cursor);
    const words = asked || wordStart < caret.cursor ? wordItems(caret.text, caret.cursor) : [];
    const show = (offer: Offer): void => set({ items: merged(offer.items, words), wordStart, incomplete: offer.incomplete, asked });
    show(NOTHING);
    flush(caret.text);
    const add = (offer: Offer): void => {
      if (mine === turn.current && stillThere(caret, latest.current.caret, wordStart)) show(offer);
    };
    fromServer(joined, caret).then(add, () => undefined);
  };
  return { ask, drop };
}

/** Whether the cursor is no longer in the word the list is of. */
const leftWord = (list: List, { text, cursor }: Caret): boolean => wordStartAt(text, cursor) !== list.wordStart;

/** As the desktop: Markdown suggests only when asked. */
function starts({ caret, path, joined }: CompletingOn, list: List | null): boolean {
  if (!caret.typed || fileLanguage(path) === 'Markdown') return false;
  if (triggersOf(joined).includes(caret.typed)) return true;
  return isWordChar(caret.typed) && (list === null || list.incomplete || leftWord(list, caret));
}

/** What the list shows: none for a word that is written out already, unless it was asked for. */
function shown(list: List | null, { text, cursor }: Caret): readonly Item[] {
  if (!list || leftWord(list, { text, cursor, typed: '' })) return [];
  if (!list.asked && cursor === list.wordStart && !list.items.length) return [];
  const items = matching(list.items, text, cursor);
  const written = items.length === 1 && items.every((item) => item.insert === text.slice(item.from, cursor));
  return !list.asked && written ? [] : items;
}

export function useCompletion(on: CompletingOn): Completion {
  const [list, setList] = useState<List | null>(null);
  const [chosen, setChosen] = useState<Chosen>({ index: 0, at: '' });
  const { ask, drop } = useAsking(on, setList);
  const { caret } = on;
  // Run once for each move of the caret, with what is then there.
  const moved = useRef(() => {});
  const written = useRef(caret.text);
  moved.current = () => {
    const stood = caret.text === written.current;
    written.current = caret.text;
    if (starts(on, list)) ask(false);
    // As on the desktop, a cursor that goes elsewhere with nothing written closes the list.
    else if (list && (stood || leftWord(list, caret))) drop();
  };
  useEffect(() => {
    moved.current();
  }, [caret]);
  const items = useMemo(() => shown(list, caret), [list, caret]);
  const at = caret.text.slice(0, caret.cursor);
  const indexOf = (was: Chosen): number => (was.at === at ? Math.min(was.index, items.length - 1) : 0);
  // Keys can come faster than the screen is drawn, as over a slow line: they work on this.
  const held = useRef(chosen);
  held.current = chosen;
  // Round the list, from either end.
  const move = (by: number): void => {
    held.current = { index: (((indexOf(held.current) + by) % items.length) + items.length) % items.length, at };
    setChosen(held.current);
  };
  const take = (): boolean => {
    let taken = false;
    withBox(on.area.current, (box) => {
      const now = docOf(box);
      // Written on since the list was drawn: nothing of it replaces what was typed.
      if (now.text !== caret.text || now.to !== caret.cursor) return;
      const index = indexOf(held.current);
      for (const item of items.slice(index, index + 1)) {
        drop();
        applyDoc(box, accept(now.text, now.to, item));
        taken = true;
      }
    });
    return taken;
  };
  return { items, selected: indexOf(chosen), ask: () => ask(true), close: drop, move, take };
}
