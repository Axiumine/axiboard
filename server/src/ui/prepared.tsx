// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A yes that runs something or lets something in is never one letter: the letter only prepares it, the screen says what
// Enter will allow, and Enter gives it. Any other key takes it back and does nothing else. An Enter typed with the letter
// (a fast line, a paste) comes before those words were painted, and gives nothing.
//
//   const yes = usePrepared(request.id, focused);
//   { key: 'y', label: 'allow', run: () => yes.prepare('Allow it?', give) }
//   <Prepared yes={yes} />   where the request is in sight
import type { KeyEvent, PasteEvent } from '@opentui/core';
import { useRenderer } from '@opentui/react';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { keyName, useShell } from './hooks';
import { useTheme } from './theme';

export interface Yes {
  /** What Enter allows now, while the answer is prepared. */
  readonly asks: string | null;
  readonly prepare: (asks: string, give: () => void) => void;
  /** The words that say it were painted. */
  readonly painted: () => void;
}

interface Held {
  readonly off: () => void;
  readonly painted: () => void;
}

interface Heard {
  readonly key: (event: KeyEvent) => void;
  readonly paste: () => void;
}

/** Takes every key and paste before anything else does. Answers how to stop. */
function takeAll(input: ReturnType<typeof useRenderer>['keyInput'], heard: Heard): () => void {
  const key = (event: KeyEvent): void => {
    event.preventDefault();
    event.stopPropagation();
    heard.key(event);
  };
  const paste = (event: PasteEvent): void => {
    event.preventDefault();
    event.stopPropagation();
    heard.paste();
  };
  input.prependListener('keypress', key);
  input.prependListener('paste', paste);
  return () => {
    input.off('keypress', key);
    input.off('paste', paste);
  };
}

/** `id` names the request on screen, and `live` says that it has the keyboard: a change of either drops the answer. */
export function usePrepared(id: string, live: boolean): Yes {
  const renderer = useRenderer();
  const { keysFree } = useShell();
  const held = useRef<Held | null>(null);
  const [waiting, setWaiting] = useState<{ readonly id: string; readonly asks: string } | null>(null);
  const has = live && keysFree;
  const now = useRef<string | null>(null);
  now.current = has ? id : null;
  const drop = useCallback(() => {
    held.current?.off();
    held.current = null;
    setWaiting(null);
  }, []);
  // Another request, or the keyboard gone elsewhere: what was prepared is for nothing on screen. One asked from the
  // list of keys is prepared a moment before the keyboard is back, and stays.
  useEffect(() => drop, [drop, id]);
  useEffect(() => {
    if (!has) drop();
  }, [drop, has]);
  const prepare = (asks: string, give: () => void): void => {
    drop();
    let painted = false;
    const off = takeAll(renderer.keyInput, {
      key: (event) => {
        const yes = painted && now.current === id && keyName(event) === 'return';
        drop();
        if (yes) give();
      },
      paste: drop,
    });
    held.current = {
      off,
      painted: () => {
        painted = true;
      },
    };
    setWaiting({ id, asks });
  };
  const asks = waiting !== null && waiting.id === now.current ? waiting.asks : null;
  return { asks, prepare, painted: () => held.current?.painted() };
}

/** What Enter allows, and that it does: drawn where the request is in sight. */
export function Prepared({ yes }: Readonly<{ yes: Yes }>): ReactNode {
  const theme = useTheme();
  if (yes.asks === null) return null;
  return (
    <box flexShrink={0} renderAfter={yes.painted}>
      <text fg={theme.warning}>{`${yes.asks} Enter allows it, any other key goes back`}</text>
    </box>
  );
}
