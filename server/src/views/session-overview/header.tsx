// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The line over the cards, as the desktop's header: how many sessions, the filters as chips that take them off, the
// pager and the page's buttons for the mouse. And, during a search, its line of results.
import type { ReactNode } from 'react';
import { clicked } from '../../ui/mouse';
import { useTheme } from '../../ui/theme';

export interface Action {
  readonly label: string;
  readonly run: () => void;
}

/** Words to click. */
function Buttons({ actions }: Readonly<{ actions: readonly Action[] }>): ReactNode {
  const theme = useTheme();
  return actions.map(({ label, run }) => (
    <text key={label} flexShrink={0} fg={theme.accent} onMouseDown={clicked(run)}>
      {` ${label}`}
    </text>
  ));
}

export interface HeaderProps {
  /** Every session's page has a title; a project's Cards have their tab. */
  readonly title: boolean;
  readonly total: number;
  readonly running: number;
  readonly chips: readonly Action[];
  /** Pages from 0. */
  readonly page: number;
  readonly pages: number;
  readonly onPage: (step: -1 | 1) => void;
  readonly actions: readonly Action[];
}

const counted = (total: number, running: number): string => `${total} session${total === 1 ? '' : 's'} · ${running} running`;

export function PageHeader({ title, total, running, chips, page, pages, onPage, actions }: HeaderProps): ReactNode {
  const theme = useTheme();
  return (
    <box height={1} flexShrink={0} flexDirection="row" overflow="hidden" paddingLeft={1}>
      <box flexGrow={1} flexShrink={1} flexBasis={0} flexDirection="row" overflow="hidden">
        <text flexShrink={0} wrapMode="none" fg={theme.muted}>
          {title ? `Session Overview · ${counted(total, running)}` : counted(total, running)}
        </text>
        <Buttons actions={chips.map(({ label, run }) => ({ label: `[${label} ×]`, run }))} />
      </box>
      {pages > 1 ? (
        <box flexShrink={0} flexDirection="row">
          <Buttons actions={[{ label: '‹', run: () => onPage(-1) }]} />
          <text flexShrink={0} fg={theme.text}>{` ${page + 1}/${pages}`}</text>
          <Buttons actions={[{ label: '›', run: () => onPage(1) }]} />
        </box>
      ) : null}
      <box flexShrink={0} flexDirection="row" paddingRight={1}>
        <Buttons actions={actions} />
      </box>
    </box>
  );
}

export interface SearchLineProps {
  readonly query: string;
  readonly results: number;
  readonly actions: readonly Action[];
}

export function SearchLine({ query, results, actions }: SearchLineProps): ReactNode {
  const theme = useTheme();
  return (
    <box height={1} flexShrink={0} flexDirection="row" overflow="hidden" paddingLeft={1}>
      <text flexShrink={1} wrapMode="none" truncate fg={theme.info}>{`Search "${query}": ${results} result${results === 1 ? '' : 's'}`}</text>
      <Buttons actions={actions} />
    </box>
  );
}
