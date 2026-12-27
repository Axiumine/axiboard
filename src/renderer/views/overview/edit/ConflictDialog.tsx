// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Another layout was saved while this one was composed: which of the two stays. Escape goes back to the edit without choosing.
import { useEffect, useRef } from 'react';
import type { ReactElement } from 'react';
import { createPortal } from 'react-dom';
import { CHANGED_ELSEWHERE, CHANGED_HINT } from '../../../../../shared/src/overview/edit-words';
import { useOverlayTarget } from '../../../ui/overlay-target';

type ConflictDialogProps = Readonly<{ onLoad: () => void; onKeep: () => void; onClose: () => void }>;

export function ConflictDialog({ onLoad, onKeep, onClose }: ConflictDialogProps): ReactElement {
  const target = useOverlayTarget('dialog');
  const dialog = useRef<HTMLDivElement>(null);
  // On the dialog itself, which is read out: on a button, a second Enter meant for Done would choose. Then back to where it was.
  useEffect(() => {
    const before = target.document.activeElement;
    dialog.current?.focus();
    return () => {
      if (before instanceof HTMLElement && before.isConnected) before.focus();
    };
  }, [target.document]);
  useEffect(() => {
    const doc = target.document;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      onClose();
    };
    doc.addEventListener('keydown', onKey, true);
    return () => {
      doc.removeEventListener('keydown', onKey, true);
    };
  }, [target.document, onClose]);
  return createPortal(
    <div className="add-project-overlay gg-dialog-overlay" data-react-owned="">
      <div ref={dialog} tabIndex={-1} className="add-project-dialog gg-dialog" role="alertdialog" aria-modal="true" aria-labelledby="ov-e-conflict" aria-describedby="ov-e-conflict-text">
        <h3 id="ov-e-conflict">{CHANGED_ELSEWHERE}</h3>
        <div className="gg-dialog-body" id="ov-e-conflict-text">
          {CHANGED_HINT}
        </div>
        <div className="add-project-actions">
          <button type="button" className="add-project-cancel-btn" onClick={onLoad}>
            Load the new one
          </button>
          <button type="button" className="add-project-add-btn gg-dialog-primary" onClick={onKeep}>
            Keep mine
          </button>
        </div>
      </div>
    </div>,
    target.body,
  );
}
