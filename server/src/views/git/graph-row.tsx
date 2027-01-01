// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One line of the History: the graph, the branches and tags on the commit, its subject, then the Date, Author and Commit
// columns. A muted commit is dim.
import type { RepoRow } from '@axiboard/shared/git-multi-history';
import { textOf } from '@axiboard/shared/text-of';
import { TextAttributes } from '@opentui/core';
import type { ReactNode } from 'react';
import { plainText } from '../../ui/plain-text';
import { useTheme, type Theme } from '../../ui/theme';
import { Avatar } from './avatar';
import { GREY, runs, type Cell } from './graph-chars';
import { dateText, refsText, type Columns } from './graph-columns';
import type { GraphSettings } from './graph-settings';
import { IssueText } from './issue-text';

/** The lanes the graph shows before it is cut: further ones would leave no room for the subject. */
export const MOST_COLUMNS = 24;

function laneColor(theme: Theme, palette: readonly string[], index: number): string {
  if (index === GREY) return theme.muted;
  const colors = palette.length ? palette : [theme.accent, theme.ok, theme.warning, theme.danger, theme.info];
  return textOf(colors[index % colors.length]);
}

/** What every row of the list is drawn with. */
export interface RowLooks {
  readonly id: string;
  readonly settings: GraphSettings;
  readonly columns: Columns;
}

export interface RepoTag {
  readonly name: string;
  readonly color: string;
}

export interface GraphRowProps {
  readonly row: RepoRow;
  readonly cells: readonly Cell[];
  readonly looks: RowLooks;
  readonly selected: boolean;
  readonly ticked: boolean;
  readonly muted: boolean;
  /** Its repository shows authors' pictures. */
  readonly avatar: boolean;
  /** The repository's name and colour, with several shown. */
  readonly repo: RepoTag | null;
}

function Column({ width, text, color }: Readonly<{ width: number; text: string; color: string }>): ReactNode {
  return (
    <box width={width} flexShrink={0} overflow="hidden" paddingLeft={1}>
      <text wrapMode="none" truncate fg={color}>
        {text}
      </text>
    </box>
  );
}

function Author({ row, looks, avatar, color }: Readonly<Pick<GraphRowProps, 'row' | 'looks' | 'avatar'> & { color: string }>): ReactNode {
  const { columns, id } = looks;
  const pictured = avatar && row.kind === 'commit';
  return (
    <box width={columns.author} flexShrink={0} flexDirection="row" overflow="hidden" paddingLeft={1}>
      {pictured ? <Avatar id={id} folder={row.folder} email={row.authorEmail} /> : null}
      <text wrapMode="none" truncate flexShrink={1} fg={color}>
        {plainText(row.authorName)}
      </text>
    </box>
  );
}

/** One cell, as the desktop's Description: a long list of names never pushes the columns away. */
function Description({ props, color, attributes }: Readonly<{ props: GraphRowProps; color: string; attributes: number }>): ReactNode {
  const { row, looks, repo } = props;
  const theme = useTheme();
  const refs = plainText(refsText(row, looks.settings.combine));
  return (
    <box flexGrow={1} flexShrink={1} flexBasis={0} flexDirection="row" overflow="hidden">
      {repo ? <text flexShrink={0} wrapMode="none" fg={repo.color}>{`${repo.name} `}</text> : null}
      {refs ? <text flexShrink={0} wrapMode="none" fg={row.isHead ? theme.ok : theme.accent}>{`${refs} `}</text> : null}
      <box flexGrow={1} flexShrink={1} flexBasis={0} overflow="hidden">
        <text wrapMode="none" truncate fg={color} attributes={attributes}>
          <IssueText folder={row.folder} text={row.subject} />
        </text>
      </box>
    </box>
  );
}

export function GraphRowText(props: GraphRowProps): ReactNode {
  const { row, cells, looks, selected, ticked, muted } = props;
  const theme = useTheme();
  const { settings, columns } = looks;
  const strong = selected ? theme.selectedText : theme.text;
  const plain = muted ? theme.muted : strong;
  const attributes = muted ? TextAttributes.DIM : TextAttributes.NONE;
  return (
    <>
      <text flexShrink={0} fg={theme.warning}>
        {ticked ? '✓' : ' '}
      </text>
      <text flexShrink={0} wrapMode="none">
        {runs(cells.slice(0, MOST_COLUMNS)).map((run, at) => (
          <span key={at} fg={laneColor(theme, settings.palette, run.color)}>
            {run.text}
          </span>
        ))}{' '}
      </text>
      <Description props={props} color={plain} attributes={attributes} />
      {columns.date ? <Column width={columns.date} text={dateText(row, settings)} color={theme.muted} /> : null}
      {columns.author ? <Author row={row} looks={looks} avatar={props.avatar} color={theme.muted} /> : null}
      {columns.commit ? <Column width={columns.commit} text={row.shortHash} color={theme.muted} /> : null}
    </>
  );
}
