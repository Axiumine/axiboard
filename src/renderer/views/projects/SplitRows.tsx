// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sessions split in one page, as a drawer draws them (split-groups.ts says which): a heading with the name of
// the session at the top left of the page, and the page's rows indented under it. What the buttons do comes from
// the list (ProjectList.tsx). The heading has no class of a section's (.pane-sec, counted by project-page/reveal.ts)
// or of a session's row.
import type { ReactElement, ReactNode } from 'react';
import { PICONS, splitIcon } from '../../ui/icons';
import { htmlNodes } from './html-nodes';

export interface SplitRowsProps {
  title: string;
  /** How many sessions the page has. */
  count: number;
  folded: boolean;
  /** The session on screen is one of them: a folded group's heading is marked as its row is. */
  here: boolean;
  /** What the sessions are doing, as the projects' dots say it: shown while the rows are folded. */
  dotHtml: string;
  onFold: () => void;
  onOpen: () => void;
  /** The rows. */
  children: ReactNode;
}

export function SplitRows({ title, count, folded, here, dotHtml, onFold, onOpen, children }: Readonly<SplitRowsProps>): ReactElement {
  const foldLabel = `${folded ? 'Show' : 'Hide'} the sessions of ${title}`;
  return (
    <div className={'pane-split' + (folded ? ' folded' : '')} role="group" aria-label={`Split: ${title}`}>
      <div className={'pane-split-head' + (folded && here ? ' here' : '')}>
        <button type="button" className="pane-split-fold" aria-expanded={!folded} title={foldLabel} aria-label={foldLabel} onClick={onFold}>
          {htmlNodes(PICONS.chevronRight(9))}
        </button>
        <button type="button" className="pane-split-open" title={`${title}: ${count} sessions in one page`} aria-label={title} onClick={onOpen}>
          {htmlNodes(splitIcon())}
          <span className="pane-split-title">{title}</span>
          <span className="pane-split-count">{count}</span>
        </button>
        {folded ? htmlNodes(dotHtml) : null}
      </div>
      {/* Hidden, not left out: the order of Pinned is read from the rows of the page (order-row.ts). */}
      <div className="pane-split-rows" hidden={folded}>
        {children}
      </div>
    </div>
  );
}
