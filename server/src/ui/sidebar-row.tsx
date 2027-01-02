// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One row of the side bar: its state, its pin, its name, then the marks, the context used and who runs it or where.
import type { ReactNode } from 'react';
import { ProjectPicture, useDrawsPictures } from '../views/projects/picture';
import { PinStar } from './list';
import { nameText } from './plain-text';
import type { SidebarRow } from './sidebar-model';
import { useTheme, type Theme } from './theme';
import { colorOf } from './tone';
import { useWidth } from './use-width';

/** From this many columns a row says the branch beside who runs it; under it, the branch alone. */
const WIDE_COLUMNS = 44;

/** Who runs it, and the branch it works on. Narrow, the branch comes first, and the context before the CLI's name. */
function placeOf({ branch, detail = '', context, bare }: SidebarRow, wide: boolean): string {
  if (!branch) return !wide && context && bare ? '' : detail;
  const named = `⎇ ${branch}`;
  return wide && detail ? `${named} ${detail}` : named;
}

/** Where the row is wide, its messages are counted too. */
const saidOf = (row: SidebarRow, wide: boolean): string => [placeOf(row, wide), wide ? row.messages : undefined].filter(Boolean).join(' · ');

/** The agent's mark is not said twice where the row names the agent. */
const flagsOf = ({ flags = '' }: SidebarRow, place: string): string => (place.includes('◇ ') ? flags.replace('◇', '') : flags);

/** The share of a row that what is said beside its name may take. */
const FACTS_SHARE = 0.55;

const lengthOf = (text: string): number => Array.from(text).length;

/**
 * "Awaiting a chan… · 12m" in `room` columns: `whole`, which says the state, is never cut; what it waits for gives way
 * first, then the age.
 */
function stateFirst(words: string, whole: string, room: number): string {
  if (lengthOf(words) <= room) return words;
  const dot = words.lastIndexOf(' · ');
  const [said, age] = dot < 0 ? [words, ''] : [words.slice(0, dot), words.slice(dot)];
  const cut = Array.from(said)
    .slice(0, Math.max(0, room - lengthOf(age) - 1))
    .join('')
    .trimEnd();
  // A letter of what follows, at least: else the ellipsis would stand for all of it.
  if (lengthOf(cut) > lengthOf(whole) + 1) return `${cut}…${age}`;
  return lengthOf(`${whole}${age}`) <= room ? `${whole}${age}` : whole;
}

interface Said {
  readonly id: 'flags' | 'context' | 'place';
  readonly text: string;
  readonly color: string;
}

/** The columns these take before what follows them. */
const takenBy = (parts: readonly Said[]): number => parts.reduce((sum, { text }) => sum + lengthOf(text) + 1, 0);

/** The branch before the state, where both have room, and the messages after it; the state goes before either. */
function stateAfterBranch({ detail = '', whole = '', branch }: SidebarRow, messages: string | undefined, room: number): string {
  const named = branch ? `⎇ ${branch} ` : '';
  const before = lengthOf(`${named}${whole}`) <= room ? named : '';
  const place = `${before}${stateFirst(detail, whole, room - lengthOf(before))}`;
  const counted = messages ? `${place} · ${messages}` : place;
  return lengthOf(counted) <= room ? counted : place;
}

/** The marks before what a row says of its place; `whole`, a state to be said, drops those that leave it no room. */
function marksOf(row: SidebarRow, theme: Theme, { plain, whole, room }: Readonly<{ plain: string; whole: string | undefined; room: number }>): Said[] {
  let marks: Said[] = [
    { id: 'flags' as const, text: flagsOf(row, plain), color: theme.muted },
    { id: 'context' as const, text: row.context?.text ?? '', color: colorOf(theme, row.context?.tone) },
  ].filter(({ text }) => text);
  while (whole !== undefined && marks.length && takenBy(marks) + lengthOf(whole) > room) marks = marks.slice(1);
  return marks;
}

/** What a row says beside its name. One with a state to say drops its marks before it cuts the state. */
function partsOf(row: SidebarRow, theme: Theme, { wide, room }: Readonly<{ wide: boolean; room: number }>): Said[] {
  const plain = saidOf(row, wide);
  // Narrow with a branch, the branch alone is said, as for any other row.
  const stated = row.whole !== undefined && (wide || !row.branch);
  const marks = marksOf(row, theme, { plain, whole: stated ? row.whole : undefined, room });
  const messages = wide ? row.messages : undefined;
  const place = stated ? stateAfterBranch(row, messages, room - takenBy(marks)) : plain;
  return place ? [...marks, { id: 'place', text: place, color: theme.muted }] : marks;
}

function Facts({ row, columns }: Readonly<{ row: SidebarRow; columns: number }>): ReactNode {
  const theme = useTheme();
  // A column of padding before them; the state fits whole however narrow the side bar is.
  const most = Math.max(Math.floor(columns * FACTS_SHARE), lengthOf(row.whole ?? '') + 1);
  const said = partsOf(row, theme, { wide: columns >= WIDE_COLUMNS, room: most - 1 });
  if (!said.length) return null;
  return (
    <box flexShrink={1} maxWidth={row.whole === undefined ? '55%' : most} overflow="hidden" paddingLeft={1}>
      <text wrapMode="none" truncate fg={theme.muted}>
        {said.map(({ id, text, color }, at) => (
          <span key={id} fg={color}>
            {/* A branch, an agent's name or what a session waits for is others' words too. */}
            {at ? ` ${nameText(text)}` : nameText(text)}
          </span>
        ))}
      </text>
    </box>
  );
}

/** A second line: its title, with `more` after it where both fit; what does not fit ends in "…". */
function secondLine(title: string, more: string | undefined, room: number): string {
  const both = more ? `${title} · ${more}` : title;
  if (Array.from(both).length <= room) return both;
  const letters = Array.from(title);
  return letters.length <= room ? title : `${letters.slice(0, room - 1).join('')}…`;
}

/** `columns` are the side bar's: a row says more where there is room. */
export function SidebarRowText({ row, selected, columns }: Readonly<{ row: SidebarRow; selected: boolean; columns: number }>): ReactNode {
  const theme = useTheme();
  const pictures = useDrawsPictures();
  const plain = selected ? theme.selectedText : theme.text;
  const { ref, width, measure } = useWidth(Number.POSITIVE_INFINITY);
  // A session's or a folder's name is often others' words.
  const title = nameText(row.title);
  return (
    <>
      {row.indent ? <box width={row.indent} flexShrink={0} /> : null}
      {row.mark ? <text flexShrink={0} fg={colorOf(theme, row.tone)}>{`${row.mark} `}</text> : null}
      <PinStar color={row.pin} />
      {pictures && row.picture ? (
        <box width={3} flexShrink={0}>
          <ProjectPicture project={row.picture} width={2} height={1} />
        </box>
      ) : null}
      <box ref={ref} onSizeChange={measure} flexGrow={1} flexShrink={1} flexBasis={0} overflow="hidden">
        <text wrapMode="none" fg={row.mark || !row.tone ? plain : colorOf(theme, row.tone)}>
          {row.below ? secondLine(title, row.more && nameText(row.more), width) : title}
        </text>
      </box>
      <Facts row={row} columns={columns} />
    </>
  );
}
