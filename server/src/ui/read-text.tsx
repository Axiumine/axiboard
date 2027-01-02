// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A text a yes depends on, shown whole: it wraps, it scrolls with the arrows, the page keys and the wheel, it says that
// there is more below, and it knows whether its end was on screen (dialog-confirm.tsx, views/away/preview.tsx,
// views/sessions/permission-ask.tsx).
//
//   const reading = useReading(request.id);
//   <ReadText text={request.text} reading={reading} focused={focused} />
//   run: () => reading.whenRead(give)
import type { BoxRenderable, Renderable, ScrollBoxRenderable } from '@opentui/core';
import { useRef, useState, type ReactNode, type RefObject } from 'react';
import { present } from '../../../src/common/present';
import { atEnd, canBeRead, notRead, useReadToEnd } from './guards';
import { useShell } from './hooks';
import { isLong, LongWords, PlainWords } from './long-text';
import { Scroll } from './scroll';
import { useTheme } from './theme';

export interface Reading {
  /** For the scrollbox of the text. */
  readonly box: RefObject<ScrollBoxRenderable | null>;
  /** The end was on screen. */
  readonly read: boolean;
  /** The text can be looked at now, all of its window on it. */
  readonly shown: () => boolean;
  /** Whether a yes may be taken, asked at the moment of a key: the end was seen, and the text can be looked at. */
  readonly seen: () => boolean;
  /** Does what a yes does, or says why not. */
  readonly whenRead: (run: () => void) => void;
}

/** `key` names what is read: another one is not read yet. `scrolls` names its keys, where they are not the usual. */
export function useReading(key: string, scrolls?: string): Reading {
  const { dialogs } = useShell();
  const box = useRef<ScrollBoxRenderable>(null);
  const read = useReadToEnd(box, key);
  const shown = (): boolean => canBeRead(box.current);
  const seen = (): boolean => (read ? shown() : atEnd(box.current));
  const whenRead = (run: () => void): void => {
    if (seen()) run();
    // What to do next, and no error: nothing went wrong.
    else dialogs.notice(notRead(box.current, scrolls), 'hint');
  };
  return { box, read, shown, seen, whenRead };
}

/**
 * How many lines the text takes and the rows it has for them, once they are laid out. Measured after each
 * draw: OpenTUI tells a <text> no change of its size, and a box that fills the room keeps its own as the text arrives.
 */
function useMeasured() {
  const holder = useRef<BoxRenderable>(null);
  const body = useRef<Renderable | null>(null);
  // A text, or the box of the lines of one that is set in.
  const keep = (made: Renderable | null): void => {
    body.current = made;
  };
  // null until the text is laid out.
  const [lines, setLines] = useState<number | null>(null);
  const [room, setRoom] = useState(0);
  const measure = (): void => {
    setLines(present(body.current, 'the text').height);
    setRoom(present(holder.current, 'the box of the text').height);
  };
  return { holder, keep, lines, room, measure };
}

/** The two columns a line of a file is set in by on a page that shows it: spaces, or the mark of a line that goes or comes. */
const SET_IN = /^[ +-] /;

/** A text whose long lines go on set in as they began, so that no part of one passes for a line of the page. */
export function SetInText({ text, color }: Readonly<{ text: string; color: string }>): ReactNode {
  // A long one is not a box for each line: its rows on screen alone are drawn.
  if (isLong(text)) return <LongWords text={text} color={color} setIn />;
  return (
    <>
      {text.split('\n').map((line, at) => {
        const indent = SET_IN.test(line) ? line.slice(0, 2) : '';
        return (
          <box key={at} flexDirection="row" flexShrink={0}>
            <text flexShrink={0} fg={color}>
              {indent}
            </text>
            <text flexGrow={1} flexShrink={1} flexBasis={0} wrapMode="word" fg={color}>
              {line.slice(indent.length) || ' '}
            </text>
          </box>
        );
      })}
    </>
  );
}

interface ReadTextProps {
  readonly text: string;
  readonly reading: Reading;
  /** With the keyboard, a text that does not fit scrolls by its keys. */
  readonly focused: boolean;
  /** The most rows it takes; left out, it fills the room there is. */
  readonly rows?: number | undefined;
  readonly color?: string | undefined;
  /** It breaks anywhere, as a command may; left out, between words, and only a word longer than a line is broken. */
  readonly anywhere?: boolean | undefined;
  /** The caller says itself that there is more. */
  readonly quiet?: boolean | undefined;
  /** Its lines that are set in go on set in (SetInText). */
  readonly setIn?: boolean | undefined;
}

/** The height of the text: all the room there is, or what its lines take up to `rows`. */
const sizeOf = (rows: number | undefined, lines: number | null) => (rows === undefined ? { flexGrow: 1, flexBasis: 0, minHeight: 1 } : { height: Math.max(1, Math.min(lines ?? rows, rows)) });

type WordsProps = Readonly<{ keep: (made: Renderable | null) => void; text: string; color: string; anywhere: boolean; setIn: boolean }>;

/** The words themselves; `keep` takes what their height is read of. */
function Words({ keep, text, color, anywhere, setIn }: WordsProps): ReactNode {
  if (setIn)
    return (
      <box ref={keep} flexDirection="column" flexShrink={0}>
        <SetInText text={text} color={color} />
      </box>
    );
  return <PlainWords keep={keep} text={text} color={color} wrap={anywhere ? 'char' : 'word'} />;
}

export function ReadText({ text, reading, focused, rows, color, anywhere = false, quiet = false, setIn = false }: ReadTextProps): ReactNode {
  const theme = useTheme();
  const { holder, keep, lines, room, measure } = useMeasured();
  const long = (lines ?? 0) > room;
  return (
    <>
      <box ref={holder} flexDirection="column" flexShrink={1} {...sizeOf(rows, lines)} renderAfter={measure}>
        <Scroll focused={focused && long} wrap box={reading.box}>
          <Words keep={keep} text={text} color={color ?? theme.text} anywhere={anywhere} setIn={setIn} />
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
