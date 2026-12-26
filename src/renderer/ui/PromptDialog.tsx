// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A small modal with one text field, for React code: the same markup and keys
// as showPromptDialog (prompt-dialog.ts, projects-view.js's twin), in the main
// window (overlay routing: a dialog brings it forward). onResult gets the
// trimmed value, or null on Cancel, Escape or an empty field; the parent then
// stops rendering it. A click on the backdrop does nothing.
import { useEffect, useRef } from 'react';
import type { ReactElement } from 'react';
import { createPortal } from 'react-dom';
import type { PromptOptions } from './prompt-dialog';
import { useOverlayTarget } from './overlay-target';
import { useGlobalEvent } from '../views/sidebar/owner-document';

export type { PromptOptions } from './prompt-dialog';

export interface PromptDialogProps extends PromptOptions {
  onResult(value: string | null): void;
}

/** `finish` answers once; `finishRef` is it for a listener that outlives a render. */
function useFinishOnce(onResult: PromptDialogProps['onResult']) {
  const done = useRef(false);
  const resultRef = useRef(onResult);
  resultRef.current = onResult;
  const finish = (result: string | null) => {
    if (done.current) return;
    done.current = true;
    resultRef.current(result);
  };
  const finishRef = useRef(finish);
  finishRef.current = finish;
  return { finish, finishRef };
}

export function PromptDialog({ title, label, value = '', placeholder = '', confirm = 'Save', help = '', type = 'text', min = '', onResult }: PromptDialogProps): ReactElement {
  const target = useOverlayTarget('dialog');
  const input = useRef<HTMLInputElement | null>(null);
  const { finish, finishRef } = useFinishOnce(onResult);

  // Heard in the sidebar's window too, while it is detached.
  useGlobalEvent('document', 'keydown', (e: KeyboardEvent) => {
    if (e.key === 'Escape') finishRef.current(null);
    if (e.key === 'Enter') finishRef.current(input.current?.value.trim() || null);
  });

  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);

  return createPortal(
    <div className="add-project-overlay" data-react-owned="">
      <div className="add-project-dialog ws-prompt">
        <h3>{title}</h3>
        {label ? <label className="new-project-label">{label}</label> : null}
        <div className="folder-input-row">
          <input
            ref={input}
            type={type}
            id="ws-prompt-input"
            autoComplete="off"
            spellCheck="false"
            placeholder={placeholder}
            defaultValue={value}
            min={min ? String(min) : undefined}
          />
        </div>
        {help ? <div className="add-project-hint" style={{ marginTop: '8px' }}>{help}</div> : null}
        <div className="add-project-actions">
          <button className="add-project-cancel-btn" type="button" onClick={() => finish(null)}>Cancel</button>
          <button className="add-project-add-btn" type="button" onClick={() => finish(input.current?.value.trim() || null)}>{confirm}</button>
        </div>
      </div>
    </div>,
    target.body,
  );
}
