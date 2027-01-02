// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A text others can make long. A short one is a <text>; of a long one only the rows on screen are drawn, and the others
// are counted. It is cut in pieces at its line ends, and each piece is counted by the same kind of native buffer that
// draws it: the end of its box is the end of the text, which a yes waits to see (guards.ts). A long one cannot be
// selected with the mouse.
//
//   <PlainWords text={output} color={theme.text} />
//
// `setIn` of <LongWords>: its lines that begin with two columns of space, "+ " or "- " go on set in as they began, so
// that no part of one passes for a line of the page around it.
import { parseColor, TextAttributes, TextBuffer, TextBufferView, type BoxRenderable, type CliRenderer, type OptimizedBuffer, type Renderable } from '@opentui/core';
import { useRenderer } from '@opentui/react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import { present } from '../../../src/common/present';
import { useRoom } from './sideways';

/** From here on a text is long. */
const LONG_CHARS = 40_000;
const LONG_LINES = 1000;
/** What one piece holds at most; a longer line is a piece of its own. */
const PIECE_LINES = 200;
const PIECE_CHARS = 16_000;

const SET_IN = /^[ +-] /;

/** Whether the text has `most` lines or more. */
export function hasLines(text: string, most: number): boolean {
  let lines = 1;
  for (let at = text.indexOf('\n'); at >= 0 && lines < most; at = text.indexOf('\n', at + 1)) lines += 1;
  return lines >= most;
}

export const isLong = (text: string): boolean => text.length > LONG_CHARS || hasLines(text, LONG_LINES);

interface Piece {
  readonly from: number;
  to: number;
  lines: number;
  readonly setIn: boolean;
}

/** The lines of the text, as many of one kind together as a piece holds. */
function piecesOf(text: string, setIn: boolean): Piece[] {
  const pieces: Piece[] = [];
  let open: Piece | undefined;
  let from = 0;
  while (from <= text.length) {
    const end = text.indexOf('\n', from);
    const to = end < 0 ? text.length : end;
    const set = setIn && SET_IN.test(text.slice(from, from + 2));
    if (open?.setIn !== set || open.lines >= PIECE_LINES || to - open.from > PIECE_CHARS) {
      open = { from, to, lines: 1, setIn: set };
      pieces.push(open);
    } else {
      open.to = to;
      open.lines += 1;
    }
    from = to + 1;
  }
  return pieces;
}

/** A native buffer with its view. */
interface Slot {
  readonly buffer: TextBuffer;
  readonly view: TextBufferView;
  /** The piece it holds; -1 for none. */
  piece: number;
  /** The two columns before each line of the piece; none where its lines are not set in. */
  marks: readonly string[];
}

interface Look {
  readonly color: string;
  readonly bold: boolean;
}

/** The rows of the box on screen. */
interface Seen {
  readonly first: number;
  readonly end: number;
}

class Painter {
  readonly #renderer: CliRenderer;
  readonly #text: string;
  readonly #wrap: 'word' | 'char';
  /** The columns before a line that is not set in: as a short set-in text has them, whose empty mark takes one. */
  readonly #margin: number;
  readonly #pieces: readonly Piece[];
  /** The rows before each piece, and at last all of them. */
  readonly #tops: Int32Array;
  #width = 0;
  /** The slot the pieces are counted in, and those that draw. */
  readonly #gauge: Slot;
  readonly #slots: Slot[] = [];

  constructor(renderer: CliRenderer, { text, wrap, setIn }: { text: string; wrap: 'word' | 'char'; setIn: boolean }) {
    this.#renderer = renderer;
    this.#text = text;
    this.#wrap = wrap;
    this.#margin = setIn ? 1 : 0;
    this.#pieces = piecesOf(text, setIn);
    this.#tops = new Int32Array(this.#pieces.length + 1);
    this.#gauge = this.#slot();
  }

  /** The rows the text takes at `width` columns. */
  rows(width: number): number {
    if (width !== this.#width) {
      this.#width = width;
      let rows = 0;
      for (const at of this.#pieces.keys()) {
        this.#fill(this.#gauge, at);
        rows += this.#gauge.view.getVirtualLineCount();
        this.#tops[at + 1] = rows;
      }
    }
    return this.#top(this.#pieces.length);
  }

  /** The rows before a piece. */
  #top(at: number): number {
    return Number(this.#tops[at]);
  }

  /** Puts a piece in a slot. */
  #fill(slot: Slot, at: number): void {
    const { from, to, setIn } = this.#piece(at);
    const slice = this.#text.slice(from, to);
    const lines = setIn ? slice.split('\n') : [];
    slot.piece = at;
    slot.marks = lines.map((line) => line.slice(0, 2));
    slot.view.setWrapWidth(this.#room(at));
    slot.buffer.setText(setIn ? lines.map((line) => line.slice(2) || ' ').join('\n') : slice);
  }

  #piece(at: number): Piece {
    return present(this.#pieces[at], 'a piece of the text');
  }

  /** The columns before the words of a piece. */
  #before(at: number): number {
    return this.#piece(at).setIn ? 2 : this.#margin;
  }

  /** The columns the words of a piece wrap at. */
  #room(at: number): number {
    return Math.max(1, this.#width - this.#before(at));
  }

  #slot(): Slot {
    const buffer = TextBuffer.create(this.#renderer.widthMethod, this.#renderer.nativeScene);
    const view = TextBufferView.create(buffer);
    view.setWrapMode(this.#wrap);
    return { buffer, view, piece: -1, marks: [] };
  }

  /** The piece that holds a row. */
  #pieceAt(row: number): number {
    let low = 0;
    let high = this.#pieces.length - 1;
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if (this.#top(middle) <= row) low = middle;
      else high = middle - 1;
    }
    return low;
  }

  /** The pieces on screen, each in a slot of its own: a frame is painted after all of them are asked for. */
  #onScreen({ first, end }: Seen): Slot[] {
    const wanted: number[] = [];
    for (let at = this.#pieceAt(first); at < this.#pieces.length && this.#top(at) < end; at += 1) wanted.push(at);
    const free = this.#slots.filter((slot) => !wanted.includes(slot.piece));
    return wanted.map((at) => {
      const held = this.#slots.find((slot) => slot.piece === at);
      if (held) return held;
      let slot = free.pop();
      if (!slot) {
        slot = this.#slot();
        this.#slots.push(slot);
      }
      this.#fill(slot, at);
      return slot;
    });
  }

  #marks(frame: OptimizedBuffer, slot: Slot, { x, y, from, count, color }: { x: number; y: number; from: number; count: number; color: string }): void {
    // From one row before the first: a mark stands where its line begins.
    const skipped = Math.min(1, from);
    const sources = slot.view.getLineSources(from - skipped, count + skipped);
    for (const [at, line] of sources.entries()) {
      if (at >= skipped && line !== sources[at - 1]) frame.drawText(String(slot.marks[line]), x, y + at - skipped, parseColor(color));
    }
  }

  draw(frame: OptimizedBuffer, box: Renderable, { color, bold }: Look): void {
    const total = this.rows(box.width);
    const seen = { first: Math.max(0, -box.y), end: Math.min(total, this.#renderer.height - box.y) };
    if (seen.first >= seen.end) return;
    for (const slot of this.#onScreen(seen)) {
      const top = this.#top(slot.piece);
      const from = Math.max(0, seen.first - top);
      const count = Math.min(seen.end, this.#top(slot.piece + 1)) - top - from;
      const y = box.y + top + from;
      slot.buffer.setDefaultFg(parseColor(color));
      slot.buffer.setDefaultAttributes(bold ? TextAttributes.BOLD : 0);
      slot.view.setViewport(0, from, this.#room(slot.piece), count);
      frame.drawTextBuffer(slot.view, box.x + this.#before(slot.piece), y);
      if (this.#piece(slot.piece).setIn) this.#marks(frame, slot, { x: box.x, y, from, count, color });
    }
  }

  destroy(): void {
    for (const { view, buffer } of [this.#gauge, ...this.#slots]) {
      view.destroy();
      buffer.destroy();
    }
  }
}

interface WordsProps {
  readonly text: string;
  readonly color: string;
  /** 'char' breaks anywhere, as a command may. */
  readonly wrap?: 'word' | 'char' | undefined;
  readonly bold?: boolean | undefined;
  readonly setIn?: boolean | undefined;
  /** Takes what is as tall as the text. */
  readonly keep?: ((made: Renderable | null) => void) | undefined;
}

/** Makes the box of a long text as tall as the text. One box holds every text, so that the place in the scroll holds. */
function useCounted(box: RefObject<BoxRenderable | null>, painter: Painter): () => void {
  /** The width it was last counted at, which a hidden box no longer says; 0 before it is laid out. */
  const width = useRef(0);
  // A new text is counted before it is drawn.
  useLayoutEffect(() => {
    if (width.current) present(box.current, 'the box of a long text').height = painter.rows(width.current);
  }, [box, painter]);
  return () => {
    const laid = present(box.current, 'the box of a long text');
    width.current = laid.width;
    laid.height = painter.rows(laid.width);
  };
}

export function LongWords({ text, color, wrap = 'word', bold = false, setIn = false, keep }: WordsProps): ReactNode {
  const renderer = useRenderer();
  const box = useRef<BoxRenderable>(null);
  const room = useRoom(box);
  const painter = useMemo(() => new Painter(renderer, { text, wrap, setIn }), [renderer, text, wrap, setIn]);
  useEffect(() => () => painter.destroy(), [painter]);
  const measure = useCounted(box, painter);
  // Until it is counted it is taller than the window: its end is not on screen. Said once: said anew after the window
  // grew, it would undo the count.
  const [uncounted] = useState(() => renderer.height + 1);
  const ref = (node: BoxRenderable | null): void => {
    box.current = node;
    keep?.(node);
  };
  return (
    <box
      ref={ref}
      flexShrink={0}
      height={uncounted}
      {...room}
      onSizeChange={measure}
      renderAfter={function (frame) {
        painter.draw(frame, this, { color, bold });
      }}
    />
  );
}

/** A text as it is, wrapped: a <text> while it is short. */
export function PlainWords(props: Readonly<WordsProps>): ReactNode {
  const { text, color, wrap = 'word', bold = false, keep } = props;
  if (isLong(text)) return <LongWords {...props} />;
  return (
    <text {...(keep && { ref: keep })} flexShrink={0} fg={color} wrapMode={wrap} attributes={bold ? TextAttributes.BOLD : 0}>
      {text}
    </text>
  );
}
