// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One line of the History: the graph, the branches and tags on the commit, its subject, its author and how long ago.
import type { RepoRow } from '@axiboard/shared/git-multi-history';
import { relativeTime } from '@axiboard/shared/session-rows';
import { textOf } from '@axiboard/shared/text-of';
import type { ReactNode } from 'react';
import { useTheme, type Theme } from '../../ui/theme';
import { GREY, runs, type Cell } from './graph-chars';

/** The lanes the graph shows before it is cut: further ones would leave no room for the subject. */
export const MOST_COLUMNS = 24;

export function laneColor(theme: Theme, palette: readonly string[], index: number): string {
  if (index === GREY) return theme.muted;
  const colors = palette.length ? palette : [theme.accent, theme.ok, theme.warning, theme.danger, theme.info];
  return textOf(colors[index % colors.length]);
}

/** "[main] [origin/main] <v1>". */
export function refsText(row: Pick<RepoRow, 'refs'>): string {
  const refs = row.refs ?? { heads: [], remotes: [], tags: [] };
  return [...refs.heads.map((name) => `[${name}]`), ...refs.remotes.map(({ remote, name }) => `[${remote}/${name}]`), ...refs.tags.map((name) => `<${name}>`)].join(' ');
}

export interface GraphRowProps {
  readonly row: RepoRow;
  readonly cells: readonly Cell[];
  readonly palette: readonly string[];
  readonly selected: boolean;
  readonly ticked: boolean;
  /** The repository's name, with several shown. */
  readonly repo: string | null;
}

export function GraphRowText({ row, cells, palette, selected, ticked, repo }: GraphRowProps): ReactNode {
  const theme = useTheme();
  const plain = selected ? theme.selectedText : theme.text;
  const refs = refsText(row);
  const who = row.kind === 'commit' ? `${row.authorName} · ${relativeTime(row.commitDate)}` : '';
  return (
    <>
      <text flexShrink={0} fg={theme.warning}>
        {ticked ? '✓' : ' '}
      </text>
      <text flexShrink={0} wrapMode="none">
        {runs(cells.slice(0, MOST_COLUMNS)).map((run, at) => (
          <span key={at} fg={laneColor(theme, palette, run.color)}>
            {run.text}
          </span>
        ))}{' '}
      </text>
      {repo ? <text flexShrink={0} fg={theme.info}>{`${repo} `}</text> : null}
      {refs ? <text flexShrink={0} fg={row.isHead ? theme.ok : theme.accent}>{`${refs} `}</text> : null}
      <box flexGrow={1} flexShrink={1} flexBasis={0} overflow="hidden">
        <text wrapMode="none" truncate fg={plain}>
          {row.subject}
        </text>
      </box>
      <box flexShrink={2} overflow="hidden" paddingLeft={1}>
        <text wrapMode="none" truncate fg={theme.muted}>
          {who}
        </text>
      </box>
    </>
  );
}
