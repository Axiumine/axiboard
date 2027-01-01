// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A list that scrolls, with a filter and a cursor that keys and the mouse move.
import type { ReactNode } from 'react';
import { Rows } from './rows';
import { useTheme } from './theme';
import { colorOf, type Tone } from './tone';
import { useCursor, type CursorOptions } from './use-cursor';

/** How one item reads. A state is a mark or words, never a colour alone. */
export interface ListRow {
  readonly title: string;
  readonly detail?: string | undefined;
  /** A character before the title, such as '●'. */
  readonly mark?: string | undefined;
  /** The colour of the mark, or of the title when there is no mark. */
  readonly tone?: Tone | undefined;
  /** Spaces before the row, for a tree. */
  readonly indent?: number | undefined;
  /** The colour of a pinned session's star, before the title. */
  readonly pin?: string | undefined;
}

export interface ListProps<T> extends Omit<CursorOptions<T>, 'textOf'> {
  readonly row: (item: T) => ListRow;
  /** What to say when there is no item. */
  readonly empty?: string | undefined;
  /** A click opens the item at once, without selecting it first. */
  readonly openOnClick?: boolean | undefined;
  /** A right click on an item (rows.tsx). */
  readonly onMenu?: ((item: T) => void) | undefined;
  /** What the filter reads of an item, when it is more than what the row shows. */
  readonly textOf?: ((item: T) => string) | undefined;
}

/** The star of a pinned session, in its own colour; nothing for another. */
export function PinStar({ color }: Readonly<{ color: string | undefined }>): ReactNode {
  return color ? (
    <text flexShrink={0} fg={color}>
      {'★ '}
    </text>
  ) : null;
}

function RowText({ row, selected }: Readonly<{ row: ListRow; selected: boolean }>): ReactNode {
  const theme = useTheme();
  const plain = selected ? theme.selectedText : theme.text;
  return (
    <>
      {row.indent ? <box width={row.indent} flexShrink={0} /> : null}
      {row.mark ? <text flexShrink={0} fg={colorOf(theme, row.tone)}>{`${row.mark} `}</text> : null}
      <PinStar color={row.pin} />
      <box flexGrow={1} flexShrink={1} flexBasis={0} overflow="hidden">
        <text wrapMode="none" fg={row.mark || !row.tone ? plain : colorOf(theme, row.tone)}>
          {row.title}
        </text>
      </box>
      {row.detail ? (
        <box flexShrink={1} maxWidth="45%" overflow="hidden" paddingLeft={1}>
          <text wrapMode="none" truncate fg={theme.muted}>
            {row.detail}
          </text>
        </box>
      ) : null}
    </>
  );
}

export function List<T>(props: ListProps<T>): ReactNode {
  const { row, empty, openOnClick, onMenu, keyOf, focused } = props;
  const shownText = (item: T): string => {
    const { title, detail } = row(item);
    return `${title} ${detail ?? ''}`;
  };
  const cursor = useCursor({ ...props, textOf: props.textOf ?? shownText });
  return (
    <Rows cursor={cursor} focused={focused} keyOf={keyOf} openOnClick={openOnClick} onMenu={onMenu} empty={empty}>
      {(item, selected) => <RowText row={row(item)} selected={selected} />}
    </Rows>
  );
}
