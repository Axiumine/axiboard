// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A dialog over the table views.
import type { ReactElement, ReactNode } from 'react';
import { Ico } from './icons';

export function Dialog({ title, onClose, children }: Readonly<{ title: string; onClose: () => void; children: ReactNode }>): ReactElement {
  return (
    <div
      className="wbd-veil"
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === 'Escape') onClose();
      }}
    >
      <div className="wbd-dialog" role="dialog" aria-modal="true" aria-label={title}>
        <header>
          <h2>{title}</h2>
          <button type="button" className="wbd-tool" aria-label="Close" onClick={onClose}>
            <Ico name="x" />
          </button>
        </header>
        <div className="wbd-dialog-body">{children}</div>
      </div>
    </div>
  );
}
