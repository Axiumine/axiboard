// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One row of the side bar: its state, its pin, its name, then the marks, the context used and who runs it or where.
import type { ReactNode } from 'react';
import { ProjectPicture, useDrawsPictures } from '../views/projects/picture';
import { PinStar } from './list';
import type { SidebarRow } from './sidebar-model';
import { useTheme } from './theme';
import { colorOf } from './tone';
import { useWidth } from './use-width';

/** From this many columns a row says the branch beside who runs it; under it, the branch alone. */
export const WIDE_COLUMNS = 44;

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

function Facts({ row, wide }: Readonly<{ row: SidebarRow; wide: boolean }>): ReactNode {
  const theme = useTheme();
  const place = saidOf(row, wide);
  const flags = flagsOf(row, place);
  const { context } = row;
  const said = [
    { id: 'flags', text: flags, color: theme.muted },
    { id: 'context', text: context?.text ?? '', color: colorOf(theme, context?.tone) },
    { id: 'place', text: place, color: theme.muted },
  ].filter(({ text }) => text);
  if (!said.length) return null;
  return (
    <box flexShrink={1} maxWidth="55%" overflow="hidden" paddingLeft={1}>
      <text wrapMode="none" truncate fg={theme.muted}>
        {said.map(({ id, text, color }, at) => (
          <span key={id} fg={color}>
            {at ? ` ${text}` : text}
          </span>
        ))}
      </text>
    </box>
  );
}

/** A second line: its title, with `more` after it where both fit; what does not fit ends in "…". */
function secondLine({ title, more }: SidebarRow, room: number): string {
  const both = more ? `${title} · ${more}` : title;
  if (Array.from(both).length <= room) return both;
  const letters = Array.from(title);
  return letters.length <= room ? title : `${letters.slice(0, room - 1).join('')}…`;
}

export function SidebarRowText({ row, selected, wide }: Readonly<{ row: SidebarRow; selected: boolean; wide: boolean }>): ReactNode {
  const theme = useTheme();
  const pictures = useDrawsPictures();
  const plain = selected ? theme.selectedText : theme.text;
  const { ref, width, measure } = useWidth(Number.POSITIVE_INFINITY);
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
          {row.below ? secondLine(row, width) : row.title}
        </text>
      </box>
      <Facts row={row} wide={wide} />
    </>
  );
}
