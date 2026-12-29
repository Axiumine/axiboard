// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Copies to the clipboard of the computer the user sits at, through the terminal (OSC 52): it works over SSH.
import { useRenderer } from '@opentui/react';
import { useCallback } from 'react';
import { useShell } from './hooks';

/** Answers a function that copies a text and says whether the terminal could be asked to. */
export function useCopy(): (text: string) => boolean {
  const renderer = useRenderer();
  const { dialogs } = useShell();
  return useCallback(
    (text) => {
      const copied = renderer.copyToClipboardOSC52(text);
      dialogs.notice(copied ? 'Copied' : 'This terminal cannot copy', copied ? 'info' : 'error');
      return copied;
    },
    [renderer, dialogs],
  );
}
