// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The frame the Factory's dialogs share, in the pattern of the squad dialog (views/schedules/squad-dialog.tsx):
// opened in the page's body, closed by Escape or its Cancel, submitted by Cmd/Ctrl+Enter.
import type { ReactElement, ReactNode } from 'react';
import { mountIsland, unmountIsland } from '../../app/mount';
import { appendToPageBody } from '../../ui/overlay-target';
import { useGlobalEvent } from '../sidebar/owner-document';

/** Open a dialog in the page's body; `render` gets the function that closes it (it removes itself). */
export function openDialog(render: (close: () => void) => ReactElement): void {
  const container = document.createElement('div');
  // A container with no class: it stays in this page's body and brings nothing forward.
  appendToPageBody(container);
  const close = (): void => {
    unmountIsland(container);
    container.remove();
  };
  mountIsland(container, render(close), { sync: true });
}

export function DialogFrame({ title, onClose, onSubmit, children }: Readonly<{
  title: string;
  onClose: () => void;
  onSubmit: () => void;
  children: ReactNode;
}>): ReactElement {
  useGlobalEvent('document', 'keydown', (event) => {
    const key = event as KeyboardEvent;
    if (key.key === 'Escape') {
      key.stopPropagation();
      onClose();
    } else if (key.key === 'Enter' && (key.metaKey || key.ctrlKey)) {
      onSubmit();
    }
  });
  return (
    <div className="new-session-overlay fx-overlay">
      <div className="new-session-dialog fx-dialog" role="dialog" aria-modal="true" aria-label={title}>
        <h3>{title}</h3>
        {children}
      </div>
    </div>
  );
}

/** What a request answered wrong, or nothing. */
export function ErrorLine({ error }: { error: string | null }): ReactElement | null {
  return error === null ? null : <div className="sd-error fx-error" role="alert">{error}</div>;
}

export function DialogActions({ label, disabled, onCancel, onSubmit }: Readonly<{
  label: string;
  disabled: boolean;
  onCancel: () => void;
  onSubmit: () => void;
}>): ReactElement {
  return (
    <div className="new-session-actions">
      <span className="ws-flex"></span>
      <button type="button" className="new-session-cancel-btn" onClick={onCancel}>Cancel</button>
      <button type="button" className="new-session-start-btn" disabled={disabled} onClick={onSubmit}>{label}</button>
    </div>
  );
}
