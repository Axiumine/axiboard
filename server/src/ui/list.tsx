// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A list that scrolls, with a filter and a cursor that keys and the mouse move.
import type { ReactNode } from 'react';
import { LabelChips, type ColouredLabel } from './chips';
import { nameText } from './plain-text';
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
  /** What stands before the title, as a project's picture. */
  readonly lead?: ReactNode;
  /** A bar of this colour before the title, for what the title names, as the repository of a row. */
  readonly swatch?: string | undefined;
  /** Labels, in their colours, between the title and the detail. */
  readonly labels?: readonly ColouredLabel[] | undefined;
  /** Words at the end of the row that are never cut, as a request's 'Conflicts': the rest gives way to them. */
  readonly state?: string | undefined;
  /** The title is the item's own words, as a comment's: the detail gives way to it. */
  readonly titleFirst?: boolean | undefined;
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

/** The labels of a row take this much of it at most: the title keeps its room. */
const LABELS = { flexShrink: 1, maxWidth: '30%', overflow: 'hidden' } as const;

/** The shorter of the two has its own width, half at most; the longer takes what is left. */
const OWN = { flexShrink: 0, maxWidth: '50%' } as const;
const REST = { flexGrow: 1, flexShrink: 1, flexBasis: 0 } as const;

/**
 * In a row with labels or a state, or whose title comes first, the title keeps its room: where not all fits, the labels
 * give way first, then the detail, then the title. The state never does.
 */
const KEPT = { title: { flexShrink: 1 }, detail: { flexGrow: 1, flexShrink: 100 }, labels: { ...LABELS, flexShrink: 10_000 } } as const;

/** What a terminal draws two columns wide, and the marks it gives none. */
const WIDE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Emoji_Presentation}\u3000-\u303f\uff01-\uff60\uffe0-\uffe6]/gu;
const MARKS = /\p{M}/gu;

/** The columns a text takes on screen: which of two is the shorter is told by these, not by its characters. */
export const columnsOf = (text: string): number => Array.from(text.replace(MARKS, '')).length + (text.match(WIDE)?.length ?? 0);

/** How the title and the detail share a row: each takes what the other leaves, and where both do not fit each has half. */
function boxesOf({ title, detail = '', labels, state, titleFirst }: ListRow) {
  if (labels?.length || state || titleFirst) return KEPT;
  const shortTitle = detail !== '' && columnsOf(title) <= columnsOf(detail);
  return shortTitle ? { title: OWN, detail: REST, labels: LABELS } : { title: REST, detail: OWN, labels: LABELS };
}

function StateWords({ state, after }: Readonly<{ state: string; after: boolean }>): ReactNode {
  const theme = useTheme();
  return (
    <text flexShrink={0} wrapMode="none" fg={theme.muted}>
      {after ? ` · ${state}` : ` ${state}`}
    </text>
  );
}

function Words({ row, color }: Readonly<{ row: ListRow; color: string }>): ReactNode {
  const theme = useTheme();
  // Titles and names are often others' words: nothing in one changes what stands beside it.
  const title = nameText(row.title);
  const detail = nameText(row.detail ?? '');
  const state = nameText(row.state ?? '');
  const boxes = boxesOf(row);
  return (
    <box flexGrow={1} flexShrink={1} flexBasis={0} flexDirection="row" overflow="hidden">
      <box {...boxes.title} overflow="hidden">
        <text wrapMode="none" fg={color}>
          {title}
        </text>
      </box>
      {row.labels?.length ? (
        <box {...boxes.labels}>
          <LabelChips labels={row.labels} />
        </box>
      ) : null}
      {detail ? (
        <box {...boxes.detail} flexDirection="row" justifyContent="flex-end" overflow="hidden" paddingLeft={1}>
          <text flexShrink={1} wrapMode="none" truncate fg={theme.muted}>
            {detail}
          </text>
        </box>
      ) : null}
      {state ? <StateWords state={state} after={detail !== ''} /> : null}
    </box>
  );
}

function RowText({ row, selected }: Readonly<{ row: ListRow; selected: boolean }>): ReactNode {
  const theme = useTheme();
  const plain = selected ? theme.selectedText : theme.text;
  return (
    <>
      {row.indent ? <box width={row.indent} flexShrink={0} /> : null}
      {row.mark ? <text flexShrink={0} fg={colorOf(theme, row.tone)}>{`${row.mark} `}</text> : null}
      <PinStar color={row.pin} />
      {row.lead}
      {row.swatch ? (
        <text flexShrink={0} fg={row.swatch}>
          {'▌'}
        </text>
      ) : null}
      <Words row={row} color={row.mark || !row.tone ? plain : colorOf(theme, row.tone)} />
    </>
  );
}

export function List<T>(props: ListProps<T>): ReactNode {
  const { row, empty, openOnClick, onMenu, keyOf, focused } = props;
  const shownText = (item: T): string => {
    const { title, detail, state } = row(item);
    return [title, detail, state].filter(Boolean).join(' ');
  };
  const cursor = useCursor({ ...props, textOf: props.textOf ?? shownText });
  return (
    <Rows cursor={cursor} focused={focused} keyOf={keyOf} openOnClick={openOnClick} onMenu={onMenu} empty={empty}>
      {(item, selected) => <RowText row={row(item)} selected={selected} />}
    </Rows>
  );
}
