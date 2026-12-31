// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The parts of the comparison view that compare.ts draws as live React roots
// (D2b): the view itself (title, Tree/List toggle, the loading note, the empty
// table and diffs areas), and the columns of the diffs, one per step. The table
// is CompareTable.tsx. The buttons are handled here (props from compare.ts);
// what changes after the draw (the active Tree/List button, the summary) is
// state the components read through a topic of the comparison's state.
import type { CSSProperties } from 'react';
import { Icon } from '../../../ui/Icon';
import { gitGraphNotify, useGitGraphTopic } from '../root';
import { CompareStatus, gitGraphCompareIcon } from './CompareTable';
import { CompareTitle } from './CompareTable';
import type { TitleCommit } from './CompareTable';
import type { CompareFile, CompareViewState } from './compare';

export interface CompareViewProps {
  /** Drawn in the popup (the × shows, the layout is the popup's) or in a window of its own. */
  inPopup: boolean;
  commits: readonly TitleCommit[];
  stepCount: number;
  /** The button for a window of its own (not in that window). */
  hasWindowButton: boolean;
  /** The × (popup only). */
  hasCloseButton: boolean;
  /** What the buttons do. */
  onClose?: () => void;
  onOpenWindow?: () => void;
  /** The comparison's state: the Tree/List button that is on, and the summary. Without it (static markup) none is on. */
  view?: CompareViewState;
  /** A Tree/List button was pressed. */
  onView?: (fileView: string) => void;
}

/** What nothing owns: the topics of a view drawn without a state. */
const NO_VIEW = {};

/** The number of steps, which the sheet lays the diffs' columns out by. */
const stepsStyle = (steps: number): CSSProperties & Record<'--gg-cmp-steps', number> => ({ '--gg-cmp-steps': steps });

const summaries = new WeakMap<object, string>();

/** The text of the summary line of `view`'s comparison (empty after the comparison is drawn anew), shown at once. */
export function gitGraphSetCompareSummary(view: CompareViewState, text: string | null): void {
  if (text === null) summaries.delete(view);
  else summaries.set(view, text);
  gitGraphNotify(view, 'summary');
}

function CompareSummary({ view }: Readonly<{ view?: CompareViewState | undefined }>) {
  useGitGraphTopic(view || NO_VIEW, 'summary');
  return (
    <div className="gg-cmp-summary" id="gg-cmp-summary">
      {(view && summaries.get(view)) || ''}
    </div>
  );
}

function ViewToggle({ view, onView }: Readonly<{ view?: CompareViewState | undefined; onView?: ((fileView: string) => void) | undefined }>) {
  useGitGraphTopic(view || NO_VIEW, 'fileView');
  const button = (name: string, label: string) => (
    <button type="button" className={`gg-toggle-btn${view && view.fileView === name ? ' active' : ''}`} data-cmp-view={name} onClick={onView ? () => onView(name) : undefined}>
      {label}
    </button>
  );
  return (
    <div className="gg-file-view-toggle gg-cmp-view-toggle">
      {button('tree', 'Tree')}
      {button('list', 'List')}
    </div>
  );
}

export const GgLoading = ({ children }: { children: string }) => (
  <div className="gg-loading">
    <span className="gg-loading-dot"></span>
    {children}
  </div>
);

export function CompareView({ inPopup, commits, stepCount, hasWindowButton, hasCloseButton, onClose, onOpenWindow, view, onView }: Readonly<CompareViewProps>) {
  return (
    <div className={`gg-cmp ${inPopup ? 'gg-cmp-in-popup' : 'gg-cmp-in-window'}`}>
      <div className="gg-cmp-head">
        <div className="gg-cmp-heading">
          <div className="gg-cmp-title">
            <span className="gg-cmp-title-label">Compare</span> <CompareTitle commits={commits} />
          </div>
          <CompareSummary view={view} />
        </div>
        <ViewToggle view={view} onView={onView} />
        {hasWindowButton ? (
          <button type="button" className="gg-icon-btn" id="gg-cmp-window" title="Open in a window of its own" onClick={onOpenWindow}>
            {gitGraphCompareIcon('popOut', 13) ? <Icon svg={gitGraphCompareIcon('popOut', 13)} /> : '⧉'}
          </button>
        ) : null}
        {hasCloseButton ? (
          <button type="button" className="gg-icon-btn gg-cmp-close" id="gg-cmp-close" title="Close (Esc)" onClick={onClose}>
            ×
          </button>
        ) : null}
      </div>
      <div className="gg-cmp-table-wrap" id="gg-cmp-table">
        <GgLoading>{`Comparing ${stepCount} step${stepCount === 1 ? '' : 's'}…`}</GgLoading>
      </div>
      <div className="gg-cmp-diffs" id="gg-cmp-diffs" style={stepsStyle(Math.max(stepCount, 1))}></div>
    </div>
  );
}

export interface DiffColumn {
  /** The step, as "A → B". */
  label: string;
  /** The file in that step (null or undefined: it did not change there). */
  file: CompareFile | null | undefined;
}

/** One column per step for the picked file: the step and the file's status in it, then a note that it did not change there, or the diff being loaded. */
export function CompareDiffColumns({ columns }: Readonly<{ columns: readonly DiffColumn[] }>) {
  return (
    <>
      {columns.map((column, i) => (
        <div key={i} className="gg-cmp-diff-col">
          <div className="gg-cmp-diff-head">
            <span className="mono">{column.label}</span>
            {column.file ? <CompareStatus file={column.file} /> : null}
          </div>
          <div className="gg-cmp-diff-body">{column.file ? <GgLoading>Loading…</GgLoading> : <div className="gg-cmp-diff-none">No change in this step</div>}</div>
        </div>
      ))}
    </>
  );
}
