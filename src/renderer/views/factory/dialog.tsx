// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The frame the Factory's dialogs share, in the pattern of the squad dialog (views/schedules/squad-dialog.tsx):
// opened in the page's body, closed by Escape or its Cancel, submitted by Cmd/Ctrl+Enter. Focus goes into it when it
// opens (its first field, else its first button), stays in it while Tab moves, and returns to where it was when it closes.
import { useLayoutEffect, useRef } from 'react';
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

const FIELDS = 'input:not([disabled]), textarea:not([disabled]), select:not([disabled])';
const FOCUSABLE = `${FIELDS}, button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])`;

/** Tab at the last control goes to the first, and Shift+Tab at the first to the last; from outside the dialog it comes in. */
function keepTab(dialog: HTMLElement, event: KeyboardEvent): void {
  // A dialog always has its Cancel button, so there is a first and a last.
  const controls = [...dialog.querySelectorAll<HTMLElement>(FOCUSABLE)];
  const first = controls.at(0) as HTMLElement;
  const last = controls.at(-1) as HTMLElement;
  const active = dialog.ownerDocument.activeElement;
  if (!dialog.contains(active)) first.focus();
  else if (event.shiftKey && active === first) last.focus();
  else if (!event.shiftKey && active === last) first.focus();
  else return;
  event.preventDefault();
}

export function DialogFrame({ title, onClose, onSubmit, children }: Readonly<{
  title: string;
  onClose: () => void;
  onSubmit: () => void;
  children: ReactNode;
}>): ReactElement {
  const dialog = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const node = dialog.current as HTMLDivElement;
    const opener = node.ownerDocument.activeElement as HTMLElement;
    // The first field, else the first button (a dialog always has its Cancel).
    ([...node.querySelectorAll<HTMLElement>(FIELDS), ...node.querySelectorAll<HTMLElement>('button:not([disabled])')].at(0) as HTMLElement).focus();
    return () => { if (opener.isConnected) opener.focus(); };
  }, []);
  useGlobalEvent('document', 'keydown', (event) => {
    const key = event as KeyboardEvent;
    if (key.key === 'Escape') {
      key.stopPropagation();
      key.preventDefault();
      onClose();
    } else if (key.key === 'Tab') {
      keepTab(dialog.current as HTMLDivElement, key);
    } else if (key.key === 'Enter' && (key.metaKey || key.ctrlKey)) {
      onSubmit();
    }
  });
  return (
    <div className="new-session-overlay fx-overlay">
      <div ref={dialog} tabIndex={-1} className="new-session-dialog fx-dialog" role="dialog" aria-modal="true" aria-label={title}>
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
