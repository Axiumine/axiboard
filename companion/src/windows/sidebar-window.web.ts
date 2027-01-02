// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useEffect } from 'react';

import { useSidebar } from '@/layout/sidebar';
import { openWindow } from './open';
import type { WindowSpec } from './window-spec';

// On a computer the sidebar's window is a page apart. That it closed, however it did, is told by the program that has the
// windows (ShellCommands.web.tsx); the rest they tell each other.
type Word = 'ask' | 'open' | 'attach';
const channel = new BroadcastChannel('axiboard-sidebar');
const say = (word: Word) => channel.postMessage(word);
const SPEC: WindowSpec = { kind: 'sidebar' };

function useWords(hear: (word: Word) => void, first: Word): void {
  useEffect(() => {
    const listen = ({ data }: MessageEvent<Word>) => hear(data);
    channel.addEventListener('message', listen);
    say(first);
    return () => channel.removeEventListener('message', listen);
  }, [hear, first]);
}

export function detachSidebar(): void {
  if (openWindow(SPEC)) useSidebar.getState().setDetached(true);
}

/** From the main window it asks the other to close; from that one it closes it. */
export function attachSidebar(): void {
  if (useSidebar.getState().isDetached) say('attach');
  else window.close();
}

/** Loaded again (new colours), the main window finds the sidebar where it was. */
const inMain = (word: Word) => {
  if (word === 'open') useSidebar.getState().setDetached(true);
};
export const useSidebarLink = (): void => useWords(inMain, 'ask');

const inSidebar = (word: Word) => {
  if (word === 'ask') say('open');
  else if (word === 'attach') window.close();
};
export const useSidebarWindow = (): void => useWords(inSidebar, 'open');
