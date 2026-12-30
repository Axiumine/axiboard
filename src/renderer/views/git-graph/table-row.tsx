// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One row of the Git Graph's table: its classes, its cells and its ref pills, drawn again only when the tab is or when
// its tick or Find mark change (table.tsx draws the rows and re-exports these).
import { memo, useLayoutEffect, useRef } from 'react';
import type { ReactElement } from 'react';
import type { GgLayoutEntry, GgRow, GgState } from './types';
import { gitGraphRowView } from './state';
import { gitGraphFormatDate, gitGraphIcon, gitGraphRefName, gitGraphRowClasses } from './render';
import { gitGraphLinkifySubject } from './details';
import { gitGraphAvatarsEnabled } from './table-holds';
import type { GgFindMark } from './table-holds';
import { GitGraphRepoCell, GitGraphRowAuthor, GitGraphStashBadge, gitGraphRefPillElements, gitGraphTooltipText, useHoverTitles } from './table-cells';
import type { GgRefPillsProps, GgShowCols } from './table-cells';
import { maybe } from '../../../common/maybe';

export const isTicked = (state: GgState, hash: string): boolean => !!maybe(state.checkedHashes)?.has(hash);

export interface GitGraphRowProps {
  row: GgRow;
  layoutEntry?: GgLayoutEntry | undefined;
  state: GgState;
  showCols: GgShowCols;
  index: number;
  /** Ticked for Compare now (the row's class and its box); the state's by default. */
  checked?: boolean;
  /** Ticked when the tab was drawn (the box's checked attribute); `checked` by default. */
  drawnChecked?: boolean;
  findMark?: GgFindMark;
  /** The row flashes (gitGraphFlashRow). */
  flash?: boolean;
  /** The tab's draw: a tooltip shown by a hover lasts until the next one, as on the elements of a draw. */
  draw?: number;
}

/** What a row is of: the Uncommitted Changes, a stash or a commit. */
function rowKindOf(row: GgRow): 'uncommitted' | 'stash' | 'commit' {
  if (row.kind === 'uncommitted') return 'uncommitted';
  return row.kind === 'stash' ? 'stash' : 'commit';
}

/** The row's classes: what it is, then its tick, its Find mark and whether it flashes. */
function rowClassName(row: GgRow, state: GgState, { checked, findMark, flash }: { checked: boolean; findMark: GgFindMark | undefined; flash: boolean | undefined }): string {
  const selected = row.hash === state.selectedHash || row.hash === state.compareHash;
  let classes = gitGraphRowClasses({ ...row, selected }, state) + (checked ? ' gg-row-checked' : '');
  if (findMark) classes += findMark === 'current' ? ' gg-find-match gg-find-current' : ' gg-find-match';
  if (flash) classes += ' gg-flash';
  return classes;
}

/** The date column: the author's or the commit's date (the setting's), and now for the Uncommitted Changes. */
function rowDateText(row: GgRow, state: GgState, kind: string): string {
  if (kind === 'uncommitted') return gitGraphFormatDate(new Date().toISOString(), state.dateFormat);
  return gitGraphFormatDate(state.dateType === 'commit' ? row.commitDate : row.authorDate, state.dateFormat);
}

const rowCommitText = (row: GgRow, kind: string): string => (kind === 'uncommitted' ? '*' : row.shortHash || (row.hash || '').slice(0, 8));

type GgHover = ReturnType<typeof useHoverTitles>;

/** The row's own tooltip, shown once the pointer has been over it. */
const rowHoverProps = (hover: GgHover, tooltip: string) => ({
  title: hover && hover.hovered('row') ? tooltip : undefined,
  onMouseEnter: hover ? () => hover.enter('row') : undefined,
});

/** The description cell: the ref pills, a stash's badge and the subject. `view` holds the row's repository's data. */
function descriptionCell({ row, kind, state, view, hover, tooltip }: { row: GgRow; kind: string; state: GgState; view: ReturnType<typeof gitGraphRowView>; hover: GgHover; tooltip: string }): ReactElement {
  const pills = kind === 'commit' || kind === 'stash' ? <GitGraphRefPills commit={row} opts={{ combineLocalAndRemote: state.combineLocalAndRemote, headBranchName: view.headBranchName }} hover={hover} tooltip={tooltip} /> : null;
  const issueLinking = view.repoConfig && view.repoConfig.issueLinking;
  // The subject is markup of the details module (links to issues): it fills its span.
  // nosemgrep: typescript.react.security.audit.react-dangerouslysetinnerhtml.react-dangerouslysetinnerhtml -- gitGraphLinkifySubject escapes the subject, the match and the link's address
  const subject = <span className="gg-subject" dangerouslySetInnerHTML={{ __html: gitGraphLinkifySubject(row.subject || '', issueLinking) }} />;
  const stashBadge = kind === 'stash' ? <GitGraphStashBadge row={row} hover={hover} tooltip={tooltip} /> : null;
  return (
    <div className="gg-cell gg-cell-description">
      {pills}
      {stashBadge}
      {subject}
    </div>
  );
}

export function GitGraphRow({ row, state, showCols, index, checked: checkedProp, drawnChecked, findMark, flash, draw }: Readonly<GitGraphRowProps>) {
  // The row's own repository: its data is the state's with one shown, its slice with several.
  const view = gitGraphRowView(state, row.hash);
  const hover = useHoverTitles(draw);
  const box = useRef<HTMLInputElement | null>(null);
  const kind = rowKindOf(row);
  const checked = checkedProp ?? isTicked(state, row.hash);
  // The box's live state follows the ticks (gitGraphRefreshChecks), its attribute the draw.
  useLayoutEffect(() => {
    if (box.current && box.current.checked !== checked) box.current.checked = checked;
  });
  const classes = rowClassName(row, state, { checked, findMark, flash });
  const dateText = rowDateText(row, state, kind);
  const avatar = kind === 'commit' && gitGraphAvatarsEnabled(state, view);
  const commitText = rowCommitText(row, kind);
  const tooltip = hover ? gitGraphTooltipText(row) : '';
  const description = descriptionCell({ row, kind, state, view, hover, tooltip });
  return (
    <div className={classes} data-gg-kind={kind} data-gg-hash={row.hash} data-row-index={index} {...rowHoverProps(hover, tooltip)}>
      <div className="gg-cell gg-cell-select" title="Select for Compare">
        <input ref={box} type="checkbox" className="gg-select-box" tabIndex={-1} aria-label="Select for Compare" defaultChecked={drawnChecked ?? checked} />
      </div>
      {showCols.repoMeta ? <GitGraphRepoCell meta={showCols.repoMeta[String(row.repoPath)]} /> : null}
      <div className="gg-cell gg-cell-graph"></div>
      {description}
      {showCols.date ? <div className="gg-cell gg-cell-date">{dateText}</div> : null}
      {showCols.author ? <GitGraphRowAuthor row={row} state={state} kind={kind} avatar={avatar} /> : null}
      {showCols.commit ? <div className="gg-cell gg-cell-commit mono">{commitText}</div> : null}
    </div>
  );
}

/** A row drawn again only when the tab is, or when its ticks or Find mark change. */
export const GitGraphRowLive = memo(
  GitGraphRow,
  (a, b) => a.row === b.row && a.layoutEntry === b.layoutEntry && a.state === b.state && a.showCols === b.showCols && a.index === b.index && a.checked === b.checked && a.drawnChecked === b.drawnChecked && a.findMark === b.findMark && a.flash === b.flash && a.draw === b.draw,
);

/** A commit's ref pills (gitGraphRefPillElements). */
export function GitGraphRefPills(props: Readonly<GgRefPillsProps>) {
  return <>{gitGraphRefPillElements(props, { refName: gitGraphRefName, icon: gitGraphIcon })}</>;
}
