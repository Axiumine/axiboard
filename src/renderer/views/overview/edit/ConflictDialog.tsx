// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Another layout was saved while this one was composed: which of the two stays. Escape goes back to the edit without choosing.
import { useEffect, useRef } from 'react';
import type { ReactElement } from 'react';
import { createPortal } from 'react-dom';
import { CHANGED_ELSEWHERE } from '../../../../../shared/src/overview/edit-words';
import { useOverlayTarget } from '../../../ui/overlay-target';

type ConflictDialogProps = Readonly<{ onLoad: () => void; onKeep: () => void; onClose: () => void }>;

export function ConflictDialog({ onLoad, onKeep, onClose }: ConflictDialogProps): ReactElement {
  const target = useOverlayTarget('dialog');
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => { first.current?.focus(); }, []);
  useEffect(() => {
    const doc = target.document;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      onClose();
    };
    doc.addEventListener('keydown', onKey, true);
    return () => { doc.removeEventListener('keydown', onKey, true); };
  }, [target.document, onClose]);
  return createPortal(
    <div className="add-project-overlay gg-dialog-overlay" data-react-owned="">
      <div className="add-project-dialog gg-dialog" role="alertdialog" aria-modal="true" aria-labelledby="ov-e-conflict" aria-describedby="ov-e-conflict-text">
        <h3 id="ov-e-conflict">{CHANGED_ELSEWHERE}</h3>
        <div className="gg-dialog-body" id="ov-e-conflict-text">The new one takes the place of what you composed, and Undo brings yours back. Yours replaces the new one.</div>
        <div className="add-project-actions">
          <button type="button" className="add-project-cancel-btn" ref={first} onClick={onLoad}>Load the new one</button>
          <button type="button" className="add-project-add-btn gg-dialog-primary" onClick={onKeep}>Keep mine</button>
        </div>
      </div>
    </div>,
    target.body,
  );
}
