// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Pieces of the Worktrees dialogs' bodies as React (the markup of wtCheck and
// dialogListHtml in worktrees-dialogs.tsx, which stays for the callers that
// hand a body as a string).
import type { ReactElement, ReactNode } from 'react';

/** A checkbox line of a dialog: the box, its label and, when there is one, the help under it. */
export function WtCheck({ id, label, help = null, checked = false }: Readonly<{ id: string; label: ReactNode; help?: ReactNode; checked?: boolean }>): ReactElement {
  return (
    <label className="wt-check">
      <input type="checkbox" id={id} defaultChecked={checked} />
      <span>
        {label}
        {help ? <span className="wt-check-help">{help}</span> : null}
      </span>
    </label>
  );
}

/** A short scrolling list for a dialog, capped at `max` lines. */
export function WtDialogList({ lines, max = 8 }: Readonly<{ lines: readonly string[]; max?: number }>): ReactElement {
  const shown = lines.slice(0, max);
  const more = lines.length - shown.length;
  return (
    <div className="np-tree mono done-running-list">
      {shown.map((line, i) => (
        <span key={i} className="np-tree-item">
          {line}
        </span>
      ))}
      {more > 0 ? (
        <span className="np-tree-item">
          <em>{`+ ${more} more`}</em>
        </span>
      ) : null}
    </div>
  );
}
