// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The frame of the dialogs about reviews and two-agent tries: a title, what it holds, and Close with what else is offered.
import type { ReactElement, ReactNode } from 'react';
import { openInBody } from '../dialogs/open-in-body';
import { useGlobalEvent } from '../sidebar/owner-document';

interface Props {
  title: string;
  error: string;
  wide?: boolean;
  actions?: ReactNode;
  onClose: () => void;
  children: ReactNode;
}

export function QualityDialog({ title, error, wide = false, actions, onClose, children }: Readonly<Props>): ReactElement {
  useGlobalEvent('document', 'keydown', (event: KeyboardEvent) => {
    if (event.key === 'Escape') onClose();
  });
  return (
    <div className="new-session-overlay">
      <div className={wide ? 'new-session-dialog agp-quality-wide' : 'new-session-dialog agp-askdlg'} role="dialog" aria-modal="true" aria-label={title}>
        <h3>{title}</h3>
        {children}
        <div className="session-config-error" role="alert" hidden={!error}>
          {error}
        </div>
        <div className="new-session-actions">
          <button type="button" className="new-session-cancel-btn" onClick={onClose}>
            Close
          </button>
          {actions}
        </div>
      </div>
    </div>
  );
}

export function openQualityDialog(render: (close: () => void) => ReactElement): void {
  openInBody(render, { holdsFocus: true });
}
