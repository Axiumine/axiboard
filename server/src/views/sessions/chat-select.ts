// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which block of the conversation the keys act on, and the user's own requests: previous, next, and the list of them. At
// the oldest one read, earlier messages are read until one of them comes in.
import { earlierChoices } from '@axiboard/shared/earlier-messages';
import { timeLabel } from '@axiboard/shared/chat/chat-groups';
import type { Prompt } from '@axiboard/shared/chat/prompts';
import type { ScrollBoxRenderable } from '@opentui/core';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { attempt } from '../../ui/attempt';
import type { KeyBinding } from '../../ui/contract';
import { useShell } from '../../ui/hooks';
import { blockId } from './chat-messages';
import type { Block } from './chat-model';

export interface Selection {
  readonly selected: Block | null;
  readonly key: string;
  /** Selects the block and brings it on screen. */
  readonly go: (key: string) => void;
  readonly select: (block: Block) => void;
  readonly step: (by: number) => void;
  readonly clear: () => void;
}

export function useSelection(blocks: readonly Block[], box: RefObject<ScrollBoxRenderable | null>): Selection {
  const [key, setKey] = useState('');
  const able = blocks.filter((block) => block.items);
  const go = (to: string): void => {
    setKey(to);
    box.current?.scrollChildIntoView(blockId(to), { align: 'nearest' });
  };
  const step = (by: number): void => {
    const at = able.findIndex((block) => block.key === key);
    const next = at < 0 ? able.at(-1) : able[at + by];
    if (next) go(next.key);
  };
  return { selected: able.find((block) => block.key === key) ?? null, key, go, select: (block) => setKey(block.key), step, clear: () => setKey('') };
}

/** What of the conversation is read, and how more of it is. */
export interface Earlier {
  readonly earlier: number;
  readonly before: number | undefined;
  readonly loadEarlier: (count: number, before: number) => Promise<void>;
}

interface Prompts {
  readonly prompts: readonly Prompt[];
  readonly blocks: readonly Block[];
  readonly selection: Selection;
  readonly reading: Earlier;
  readonly box: RefObject<ScrollBoxRenderable | null>;
}

const EARLIER = 'earlier';

/** Reads the most one call may, and goes to the request before the oldest there was once one comes in. */
function useOlder(shown: readonly Prompt[], selection: Selection, reading: Earlier) {
  const { dialogs } = useShell();
  /** The oldest request there was when earlier messages were asked for; null while none are waited for. */
  const [waiting, setWaiting] = useState<string | null>(null);
  const load = (): void => {
    const count = earlierChoices(reading.earlier).at(-1);
    const { before } = reading;
    if (count === undefined || before === undefined) setWaiting(null);
    else void attempt(dialogs, () => reading.loadEarlier(count, before));
  };
  const arrive = (): void => {
    if (waiting === null) return;
    const oldest = shown.findIndex((prompt) => prompt.id === waiting);
    const found = shown.slice(0, oldest < 0 ? shown.length : oldest).at(-1);
    if (!found) load();
    else {
      setWaiting(null);
      selection.go(found.id);
    }
  };
  // What came is looked at once it came, with all as it is then.
  const latest = useRef(arrive);
  latest.current = arrive;
  useEffect(() => latest.current(), [reading.earlier]);
  const ask = (): void => {
    const oldest = shown.slice(0, 1).map((prompt) => prompt.id);
    setWaiting(oldest.join(''));
    load();
  };
  return { ask, load };
}

/** The Prompts list: the requests read so far, the newest chosen, and the way to older ones. */
function usePromptList(shown: readonly Prompt[], selection: Selection, { earlier, load }: { earlier: number; load: () => void }): () => Promise<void> {
  const { dialogs } = useShell();
  return async () => {
    const now = Date.now();
    const choices = shown.map((prompt) => ({ id: prompt.id, title: prompt.label.slice(0, 80), detail: prompt.time === undefined ? '' : timeLabel(prompt.time, now) }));
    const older = earlier ? [{ id: EARLIER, title: 'Load earlier messages', detail: `${earlier} older are not listed` }] : [];
    const newest = choices.slice(-1).map((choice) => choice.id);
    const picked = await dialogs.pick({ title: 'Your prompts', choices: [...older, ...choices], initial: newest.join('') });
    if (picked === EARLIER) load();
    else if (picked !== null) selection.go(picked);
  };
}

export function usePromptKeys({ prompts, blocks, selection, reading, box }: Prompts): KeyBinding[] {
  const places = new Map(blocks.map((block, at) => [block.key, at]));
  const shown = prompts.filter((prompt) => places.has(prompt.id));
  const here = places.get(selection.key) ?? blocks.length;
  const { ask, load } = useOlder(shown, selection, reading);
  const list = usePromptList(shown, selection, { earlier: reading.earlier, load });
  const previous = (): void => {
    const found = shown.findLast((prompt) => Number(places.get(prompt.id)) < here);
    if (found) selection.go(found.id);
    else ask();
  };
  const next = (): void => {
    const found = shown.find((prompt) => Number(places.get(prompt.id)) > here);
    if (found) selection.go(found.id);
    else {
      selection.clear();
      box.current?.scrollTo(Number.POSITIVE_INFINITY);
    }
  };
  return [
    { key: ',', label: 'previous prompt', run: previous },
    { key: '.', label: 'next prompt', run: next },
    { key: 'shift+p', label: 'prompts', run: () => void list() },
  ];
}
