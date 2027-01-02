// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useEffect, useRef, useState } from 'react';
import type { TextInputInstance } from 'react-native';

import { cursorMoved } from '@/dictation/dictation';
import { setDraftText } from '@/sessions/drafts';
import { putAtSlash, slashBefore } from './slash';

/**
 * The command being typed in the chat's field, at the cursor (slash.ts), and what puts a pick in its place. The keyboard stays
 * open and the cursor goes after the pick, as the user goes on writing. `typed` is null where there is none, and where `isOn`
 * is false: there only a text that is all a command is completed, and the "/" button is in sight for the rest.
 */
export function useTypedSlash(sessionId: string, text: string, isOn: boolean) {
  const field = useRef<TextInputInstance>(null);
  const [cursor, setCursor] = useState(text.length);
  const slash = isOn ? slashBefore(text, cursor) : null;
  // The field is told where its cursor goes once it holds the new text: by itself it leaves it at the end.
  const goesTo = useRef<number | null>(null);
  useEffect(() => {
    if (goesTo.current === null) return;
    field.current?.setSelection(goesTo.current, goesTo.current);
    goesTo.current = null;
  }, [text]);
  return {
    field,
    typed: slash?.typed ?? null,
    onCursor: (at: number) => {
      setCursor(at);
      cursorMoved(sessionId, at);
    },
    pick: (command: string) => {
      if (!slash) return;
      const next = putAtSlash(text, slash, command);
      goesTo.current = next.cursor;
      setDraftText(sessionId, next.text);
      setCursor(next.cursor);
      cursorMoved(sessionId, next.cursor);
    },
  };
}
