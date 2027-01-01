// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What floats over the editor at its cursor: the list of suggestions under it, the signature of the call being written
// over it. What a server says is shown as text.
import { TextAttributes, type BoxRenderable, type TextareaRenderable } from '@opentui/core';
import type { ReactNode, RefObject } from 'react';
import { plainText } from '../../ui/plain-text';
import { useTheme } from '../../ui/theme';
import type { Item } from './code-completion';
import type { Signature } from './code-help';

interface Anchored {
  readonly area: RefObject<TextareaRenderable | null>;
  readonly frame: RefObject<BoxRenderable | null>;
  readonly width: number;
  readonly height: number;
  /** Over the cursor's line, else under it; the other side where there is no room. */
  readonly over: boolean;
  readonly children: ReactNode;
}

/** A box at the cursor, kept inside the editor. */
function AtCursor({ area, frame, width, height, over, children }: Anchored): ReactNode {
  const theme = useTheme();
  const box = area.current;
  const host = frame.current;
  if (!box || !host) return null;
  const { visualRow, visualCol } = box.visualCursor;
  const row = box.y - host.y + visualRow;
  const under = row + 1;
  const fitsUnder = under + height <= host.height;
  const fitsOver = row - height >= 0;
  const above = over ? fitsOver || !fitsUnder : !fitsUnder && fitsOver;
  const wide = Math.min(width, host.width);
  const left = Math.max(0, Math.min(box.x - host.x + visualCol, host.width - wide));
  return (
    <box position="absolute" left={left} top={above ? Math.max(0, row - height) : under} width={wide} height={height} zIndex={20} backgroundColor={theme.raised} flexDirection="column">
      {children}
    </box>
  );
}

const ROWS = 8;
const WIDEST = 60;

type ListProps = Omit<Anchored, 'width' | 'height' | 'over' | 'children'> & { readonly items: readonly Item[]; readonly selected: number };

function rowText(item: Item, chosen: boolean): string {
  const detail = item.detail ? `  ${item.detail}` : '';
  return plainText(`${chosen ? '›' : ' '} ${item.label}${detail}`);
}

export function CompletionList({ area, frame, items, selected }: ListProps): ReactNode {
  const theme = useTheme();
  if (!items.length) return null;
  const first = Math.max(0, Math.min(selected - ROWS + 1, items.length - ROWS));
  const rows = items.slice(first, first + ROWS);
  const about = items.slice(selected, selected + 1).map((item) => item.doc);
  const doc = plainText(about.join('')).split('\n', 1).join('');
  const width = Math.min(WIDEST, Math.max(32, ...rows.map((item) => rowText(item, false).length + 1)));
  return (
    <AtCursor area={area} frame={frame} width={width} height={rows.length + 1} over={false}>
      {rows.map((item, at) => {
        const chosen = first + at === selected;
        return (
          <text key={first + at} height={1} wrapMode="none" truncate fg={chosen ? theme.selectedText : theme.text} {...(chosen ? { bg: theme.selected } : {})}>
            {rowText(item, chosen)}
          </text>
        );
      })}
      <text height={1} wrapMode="none" truncate fg={theme.muted}>
        {doc || `${selected + 1}/${items.length}  enter accept · esc close`}
      </text>
    </AtCursor>
  );
}

type TipProps = Omit<Anchored, 'width' | 'height' | 'over' | 'children'> & { readonly signature: Signature | null };

export function SignatureTip({ area, frame, signature }: TipProps): ReactNode {
  const theme = useTheme();
  if (!signature) return null;
  const { label, from, to, doc, index, count } = signature;
  const first = plainText(doc).split('\n', 1).join('');
  const of = count > 1 ? `${index}/${count} ` : '';
  const width = Math.min(WIDEST + 20, Math.max(of.length + label.length, first.length) + 2);
  return (
    <AtCursor area={area} frame={frame} width={width} height={first ? 2 : 1} over>
      <text height={1} wrapMode="none" truncate fg={theme.text}>
        {of}
        {plainText(label.slice(0, from))}
        <span fg={theme.accent} attributes={TextAttributes.BOLD}>
          {plainText(label.slice(from, to))}
        </span>
        {plainText(label.slice(to))}
      </text>
      {first ? (
        <text height={1} wrapMode="none" truncate fg={theme.muted}>
          {first}
        </text>
      ) : null}
    </AtCursor>
  );
}
