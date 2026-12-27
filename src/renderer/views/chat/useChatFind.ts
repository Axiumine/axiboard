// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Cmd/Ctrl+F in the conversation: the blocks the search opened, the text of the
// folded ones and the bar's state (chat-find.ts searches).
import { useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { useKeyBinding } from '../../app/keymap/react';
import { nodeOf } from '../../ui/event-target';
import { createFindController } from '../../ui/find/find-controller';
import { createChatFindEngine } from './chat-find';
import type { foldSegments } from './chat-find';

const isMacPlatform = () => typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

/** Cmd+F on a Mac, Ctrl+F elsewhere, with nothing else held. */
function isFindPress(event: KeyboardEvent): boolean {
  const mod = isMacPlatform() ? event.metaKey : event.ctrlKey;
  return mod && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'f';
}

/** A press in the conversation, or nowhere in particular. */
function isForConversation(event: KeyboardEvent, panel: Element): boolean {
  const target = nodeOf(event.target);
  return !target || target === document.body || target === document.documentElement || panel.contains(target);
}

type Searched = {
  content: RefObject<HTMLDivElement | null>;
  scroller: RefObject<HTMLDivElement | null>;
  folds: ReturnType<typeof foldSegments>;
  loading: boolean;
  /** How many times the view was sent somewhere (useChatScroll.ts). */
  moves: RefObject<number>;
};

/** The find shortcut, for a press in the conversation; `focusBack` keeps what had the focus there. */
function useFindShortcut(view: RefObject<HTMLDivElement | null>, focusBack: RefObject<HTMLElement | null>, controller: ReturnType<typeof createFindController>): void {
  useKeyBinding({
    id: 'chat-find',
    target: 'document',
    phase: 'capture',
    windows: 'this',
    handler: (event) => {
      if (!isFindPress(event)) return false;
      const root = view.current;
      if (!root || !root.getClientRects().length) return false;
      const panel = root.closest('.chat-panel') || root;
      if (!isForConversation(event, panel)) return false;
      event.preventDefault();
      const focused = document.activeElement;
      if (focused instanceof HTMLElement && panel.contains(focused) && !focused.closest('.chat-find-bar')) focusBack.current = focused;
      controller.open();
      return true;
    },
  });
}

export function useChatFind({ content, scroller, folds, loading, moves }: Searched) {
  const view = useRef<HTMLDivElement>(null);
  const [opened, setOpened] = useState<ReadonlyMap<string, number>>(() => new Map());
  const foldsRef = useRef(folds);
  foldsRef.current = folds;
  const focusBack = useRef<HTMLElement | null>(null);
  const [find] = useState(() => {
    const engine = createChatFindEngine({
      column: () => content.current,
      scroller: () => scroller.current,
      folds: () => foldsRef.current,
      moved: () => {
        moves.current++;
      },
      open: (ids) =>
        setOpened((prev) => {
          const next = new Map(prev);
          for (const id of ids) next.set(id, (next.get(id) || 0) + 1);
          return next;
        }),
      focus: () => {
        const back = focusBack.current;
        if (back && back.isConnected) back.focus({ preventScroll: true });
      },
    });
    return { engine, controller: createFindController(engine, { delay: 100 }) };
  });
  // Leaving the conversation takes its marks away (the highlight registry is the page's).
  useEffect(() => () => find.controller.close({ focus: false }), [find]);
  // The rows' element is new once the conversation has loaded: search it.
  useEffect(() => {
    find.engine.contentChanged();
  }, [find, loading]);
  useFindShortcut(view, focusBack, find.controller);

  return { view, opened, controller: find.controller };
}
