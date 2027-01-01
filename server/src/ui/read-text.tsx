// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A text a yes depends on, shown whole: it wraps, it scrolls with the arrows, the page keys and the wheel, it says that
// there is more below, and it knows whether its end was on screen (dialog-confirm.tsx, views/away/preview.tsx,
// views/sessions/permission-ask.tsx).
//
//   const reading = useReading(request.id);
//   <ReadText text={request.text} reading={reading} focused={focused} />
//   run: () => reading.whenRead(give)
import type { BoxRenderable, ScrollBoxRenderable, TextRenderable } from '@opentui/core';
import { useRef, useState, type ReactNode, type RefObject } from 'react';
import { present } from '../../../src/common/present';
import { atEnd, useReadToEnd } from './guards';
import { useShell } from './hooks';
import { Scroll } from './scroll';
import { useTheme } from './theme';

export interface Reading {
  /** For the scrollbox of the text. */
  readonly box: RefObject<ScrollBoxRenderable | null>;
  /** The end was on screen. */
  readonly read: boolean;
  /** The same, asked at the moment of a key. */
  readonly seen: () => boolean;
  /** Does what a yes does, or says that the end was not seen yet. */
  readonly whenRead: (run: () => void) => void;
}

/** `key` names what is read: another one is not read yet. */
export function useReading(key: string): Reading {
  const { dialogs } = useShell();
  const box = useRef<ScrollBoxRenderable>(null);
  const read = useReadToEnd(box, key);
  const seen = (): boolean => read || atEnd(box.current);
  const whenRead = (run: () => void): void => {
    if (seen()) run();
    else dialogs.notice('Read to the end first: the arrows or page down.', 'error');
  };
  return { box, read, seen, whenRead };
}

/**
 * How many lines the text takes and the rows and columns it has for them, once they are laid out. Measured after each
 * draw: OpenTUI tells a <text> no change of its size, and a box that fills the room keeps its own as the text arrives.
 */
function useMeasured() {
  const holder = useRef<BoxRenderable>(null);
  const body = useRef<TextRenderable>(null);
  // null until the text is laid out.
  const [lines, setLines] = useState<number | null>(null);
  const [room, setRoom] = useState(0);
  const [width, setWidth] = useState(Number.POSITIVE_INFINITY);
  const measure = (): void => {
    const box = present(holder.current, 'the box of the text');
    setLines(present(body.current, 'the text').height);
    setRoom(box.height);
    setWidth(box.width);
  };
  return { holder, body, lines, room, width, measure };
}

interface ReadTextProps {
  readonly text: string;
  readonly reading: Reading;
  /** With the keyboard, a text that does not fit scrolls by its keys. */
  readonly focused: boolean;
  /** The most rows it takes; left out, it fills the room there is. */
  readonly rows?: number | undefined;
  readonly color?: string | undefined;
  /** It breaks anywhere, as a command may; left out, between words where every word fits on a line. */
  readonly anywhere?: boolean | undefined;
  /** The caller says itself that there is more. */
  readonly quiet?: boolean | undefined;
}

/** A word cut at the side would never be read: with one that long, the lines break anywhere. */
const hasLongWord = (text: string, width: number): boolean => text.split(/\s+/).some((word) => word.length >= width);

/** The height of the text: all the room there is, or what its lines take up to `rows`. */
const sizeOf = (rows: number | undefined, lines: number | null) => (rows === undefined ? { flexGrow: 1, flexBasis: 0, minHeight: 1 } : { height: Math.max(1, Math.min(lines ?? rows, rows)) });

const wrapOf = (anywhere: boolean, text: string, width: number): 'char' | 'word' => (anywhere || hasLongWord(text, width) ? 'char' : 'word');

export function ReadText({ text, reading, focused, rows, color, anywhere = false, quiet = false }: ReadTextProps): ReactNode {
  const theme = useTheme();
  const { holder, body, lines, room, width, measure } = useMeasured();
  const long = (lines ?? 0) > room;
  return (
    <>
      <box ref={holder} flexDirection="column" flexShrink={1} {...sizeOf(rows, lines)} renderAfter={measure}>
        <Scroll focused={focused && long} wrap box={reading.box}>
          <text ref={body} flexShrink={0} fg={color ?? theme.text} wrapMode={wrapOf(anywhere, text, width)}>
            {text}
          </text>
        </Scroll>
      </box>
      {long && !reading.read && !quiet ? (
        <text flexShrink={0} fg={theme.warning}>
          There is more below: scroll to the end.
        </text>
      ) : null}
    </>
  );
}
