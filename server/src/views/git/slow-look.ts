// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A view that is on screen looks again on a slow beat, and when the terminal comes back to the front: on Linux the
// computer is told of nothing when an agent or an editor changes a file. What is on screen is read again only when a
// look says something else, so an unchanged repository draws nothing.
import { useFocus } from '@opentui/react';
import { useEffect, useRef } from 'react';
import type { Link } from '../../link/link';
import { useShell, type Loaded } from '../../ui/hooks';

/** How long between two looks, at least. */
const LOOK_MS = 4000;
/** A slow look is waited for ten times as long: looking takes a tenth of the time at most. */
const SLOWNESS = 10;

interface SlowLook {
  /** Looks at once, unless a look is under way. */
  readonly now: () => void;
  readonly stop: () => void;
}

/** Looks `everyMs` apart, longer where a look is slow; never two at once. A look that fails is tried again. */
export function createSlowLook(look: () => Promise<unknown>, everyMs = LOOK_MS): SlowLook {
  let timer: NodeJS.Timeout | undefined;
  let busy = false;
  let stopped = false;
  function wait(ms: number): void {
    timer = setTimeout(now, ms);
    // It never keeps the program running by itself.
    timer.unref();
  }
  function now(): void {
    if (busy || stopped) return;
    busy = true;
    clearTimeout(timer);
    const started = Date.now();
    const next = (): void => {
      busy = false;
      if (!stopped) wait(Math.max(everyMs, (Date.now() - started) * SLOWNESS));
    };
    void look().then(next, next);
  }
  wait(everyMs);
  return {
    now,
    stop: () => {
      stopped = true;
      clearTimeout(timer);
    },
  };
}

/** Looks with `read` while the view is there, and has `shown` read again when the answer is no longer the one it shows. */
export function useSlowLook<T>(shown: Pick<Loaded<T>, 'data' | 'error' | 'reload'>, read: (link: Link) => Promise<T>): void {
  const { link } = useShell();
  const latest = useRef({ shown, read });
  latest.current = { shown, read };
  const looking = useRef<SlowLook | null>(null);
  useEffect(() => {
    const look = createSlowLook(async () => {
      const { shown: at, read: again } = latest.current;
      // The first read is still on its way.
      if (at.data === undefined && at.error === null) return;
      const fresh = await again(link);
      if (JSON.stringify(fresh) !== JSON.stringify(latest.current.shown.data)) latest.current.shown.reload();
    });
    looking.current = look;
    return look.stop;
  }, [link]);
  useFocus(() => looking.current?.now());
}
