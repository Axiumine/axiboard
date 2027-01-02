// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Panel.tsx — the shape of the panels beside the board.
import type { ReactElement, ReactNode } from 'react';
import { Button } from './Button';

export function Panel({ title, side, onClose, children }: Readonly<{ title: string; side: 'left' | 'right'; onClose: () => void; children: ReactNode }>): ReactElement {
  return (
    <aside className={`wb-panel wb-panel-${side}`} aria-label={title}>
      <header>
        <h3>{title}</h3>
        <Button icon="close" label="Close panel" size={14} onClick={onClose} />
      </header>
      <div className="wb-panel-body">{children}</div>
    </aside>
  );
}
