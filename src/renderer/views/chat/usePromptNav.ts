// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Going from one of the user's requests to another: to one of the list, or to
// the one before or after what is in view. Before the oldest one read, earlier
// messages are loaded until one comes in.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { earlierChoices } from '../../../../shared/src/earlier-messages';
import { useKeyBinding } from '../../app/keymap/react';
import { commandOf, DIALOGS } from '../../app/shortcuts/bindings';
import { nodeOf } from '../../ui/event-target';
import { promptSteps } from './prompt-steps';
import type { Prompt } from '../../../../shared/src/chat/prompts';
import type { ChatScroll } from './useChatScroll';

/** The room left above a request gone to. */
const MARGIN = 8;
/** The keys that scroll the conversation. */
const SCROLL_KEYS = new Set(['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' ']);

export type PromptNavProps = {
  scroller: RefObject<HTMLDivElement | null>;
  scroll: ChatScroll;
  earlier: number;
  loadingEarlier: boolean;
  onLoadEarlier: ((count: number) => void) | undefined;
};

/** Where each request drawn starts, from the top of what is in view. */
function tops(el: HTMLElement): Map<string | undefined, number> {
  const from = el.getBoundingClientRect().top;
  return new Map([...el.querySelectorAll<HTMLElement>('[data-prompt]')].map((row) => [row.dataset.prompt, row.getBoundingClientRect().top - from]));
}

/** The request before (-1) or after (1) the one at the top of the view. */
function neighbour(el: HTMLElement, prompts: Prompt[], direction: -1 | 1): Prompt | undefined {
  const at = tops(el);
  const past = (prompt: Prompt): boolean => (Number(at.get(prompt.id)) - MARGIN) * direction > 1;
  return direction < 0 ? [...prompts].reverse().find(past) : prompts.find(past);
}

function useGoTo({ scroller, scroll }: PromptNavProps) {
  return (id: string): void => {
    const el = scroller.current;
    if (el) scroll.leave(el, el.scrollTop + Number(tops(el).get(id)) - MARGIN);
  };
}

/** A Previous prompt that waits for earlier messages. */
type Waiting = { first: string | undefined; earlier: number; moves: number };

/** Calls `giveUp` when the user scrolls the conversation by hand while something waits. */
function useScrolledByHand(waits: boolean, scroller: PromptNavProps['scroller'], giveUp: () => void): void {
  useEffect(() => {
    const el = scroller.current;
    if (!waits || !el) return undefined;
    const doc = el.ownerDocument;
    // With the focus on nothing, the keys scroll what was clicked last: the body counts too.
    const onKey = (event: KeyboardEvent): void => {
      if (SCROLL_KEYS.has(event.key) && (event.target === doc.body || el.contains(nodeOf(event.target)))) giveUp();
    };
    el.addEventListener('wheel', giveUp, { passive: true });
    el.addEventListener('pointerdown', giveUp);
    doc.addEventListener('keydown', onKey);
    return () => {
      el.removeEventListener('wheel', giveUp);
      el.removeEventListener('pointerdown', giveUp);
      doc.removeEventListener('keydown', onKey);
    };
  }, [waits, scroller, giveUp]);
}

function useEarlierPrompt(prompts: Prompt[], props: PromptNavProps, goTo: (id: string) => void) {
  const { earlier, loadingEarlier, onLoadEarlier, scroll } = props;
  const [waiting, setWaiting] = useState<Waiting | null>(null);
  const giveUp = useCallback(() => setWaiting(null), []);
  useScrolledByHand(!!waiting, props.scroller, giveUp);

  /** Reads the most one call may; `first` is the oldest request there was. */
  const ask = (first: string | undefined): void => {
    const count = earlierChoices(earlier).at(-1);
    if (!count || !onLoadEarlier) {
      setWaiting(null);
      return;
    }
    setWaiting({ first, earlier, moves: scroll.moves.current });
    onLoadEarlier(count);
  };

  const arrive = (): void => {
    if (!waiting || loadingEarlier) return;
    const at = prompts.findIndex((prompt) => prompt.id === waiting.first);
    const found = prompts.slice(0, at < 0 ? prompts.length : at).at(-1);
    // The user went elsewhere meanwhile, or nothing came (an error): give up.
    if (scroll.moves.current !== waiting.moves) setWaiting(null);
    else if (found) {
      goTo(found.id);
      setWaiting(null);
    } else if (earlier < waiting.earlier) ask(waiting.first);
    else setWaiting(null);
  };
  const arrived = useRef(arrive);
  arrived.current = arrive;
  useEffect(() => {
    arrived.current();
  }, [loadingEarlier, earlier, prompts]);

  return ask;
}

export function usePromptNav(prompts: Prompt[], props: PromptNavProps) {
  const { scroller, scroll } = props;
  const goTo = useGoTo(props);
  const loadBefore = useEarlierPrompt(prompts, props, goTo);

  const step = (direction: -1 | 1): void => {
    const el = scroller.current;
    if (!el) return;
    const found = neighbour(el, prompts, direction);
    if (direction < 0) {
      if (found) goTo(found.id);
      else loadBefore(prompts[0]?.id);
    } else if (found && el.scrollHeight - el.scrollTop - el.clientHeight > 1) goTo(found.id);
    else scroll.jump();
  };

  const latest = useRef(step);
  latest.current = step;
  useEffect(() => {
    promptSteps.run = (direction) => latest.current(direction);
    return () => {
      promptSteps.run = null;
    };
  }, []);

  useKeyBinding({
    id: 'chat-prompts',
    target: 'document',
    phase: 'capture',
    windows: 'both',
    handler: (event) => {
      const command = commandOf(event);
      if (command !== 'previous-prompt' && command !== 'next-prompt') return false;
      if (!scroller.current?.getClientRects().length) return false;
      event.preventDefault();
      if (!event.repeat && !document.querySelector(DIALOGS)) step(command === 'previous-prompt' ? -1 : 1);
      return true;
    },
  });

  return { step, goTo };
}
