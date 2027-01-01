// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Copies to the clipboard of the computer the user sits at, through the terminal (OSC 52): it works over SSH. A terminal
// does not answer, and may ignore it, as a tmux on the way does when not set for it: what is said promises nothing.
import { useRenderer } from '@opentui/react';
import { useCallback } from 'react';
import { useShell } from './hooks';

/** OpenTUI throws, and does not answer false, when its terminal is not in a state to be asked. */
function asked(copy: () => boolean): boolean {
  try {
    return copy();
  } catch {
    return false;
  }
}

/** Answers what sends a text to the clipboard with no word said, as the desktop does with what a program copies. */
export function useProgramCopy(): (text: string) => void {
  const renderer = useRenderer();
  return useCallback(
    (text) => {
      asked(() => renderer.copyToClipboardOSC52(text));
    },
    [renderer],
  );
}

/** Answers a function that sends a text to the terminal's clipboard, and whether it could be sent. */
export function useCopy(): (text: string) => boolean {
  const renderer = useRenderer();
  const { dialogs } = useShell();
  return useCallback(
    (text) => {
      const copied = asked(() => renderer.copyToClipboardOSC52(text));
      dialogs.notice(copied ? 'Sent to the clipboard of your terminal' : 'This terminal cannot copy', copied ? 'info' : 'error');
      return copied;
    },
    [renderer, dialogs],
  );
}
