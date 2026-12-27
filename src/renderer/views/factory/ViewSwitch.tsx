// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The two-option switch above the jobs: the board or the Gantt view.
import type { ReactElement } from 'react';

export type JobsView = 'board' | 'gantt';

const OPTIONS: readonly { view: JobsView; label: string }[] = [
  { view: 'board', label: 'Board' },
  { view: 'gantt', label: 'Gantt' },
];

export function ViewSwitch({ view, onChange }: Readonly<{ view: JobsView; onChange: (view: JobsView) => void }>): ReactElement {
  return (
    <div className="fx-view-switch" role="group" aria-label="View">
      {OPTIONS.map((option) => (
        <button key={option.view} type="button" className="fx-btn" aria-pressed={view === option.view} onClick={() => onChange(option.view)}>
          {option.label}
        </button>
      ))}
    </div>
  );
}
