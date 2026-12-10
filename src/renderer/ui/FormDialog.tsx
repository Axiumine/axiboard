// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The form dialog and the Cancel/Continue confirmation for React code: the
// markup, keys and busy/error states of openFormDialog / confirmDestructive
// (form-dialog.ts, twins of git-graph-dialogs.js's scaffold), in the main
// window (overlay routing: a dialog brings it forward). The parent renders
// it while it is open, and stops when Cancel or Escape call onCancel, or when
// its onSubmit is done (as the legacy callers call close()):
//
//   <FormDialog title="Rename branch" primaryLabel="Rename" onSubmit={async () => { await rename(); setOpen(false); }} onCancel={() => setOpen(false)}>
//     <div className="gg-field">…</div>
//   </FormDialog>
//
// onSubmit may be async: while it runs every field and button is disabled and
// the primary button spins; a throw shows its message and enables the dialog again.
import { useEffect, useRef, useState } from 'react';
import type { ReactElement, ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { isSubmitKey } from './form-dialog';
import { useOverlayTarget } from './overlay-target';

export interface FormDialogProps {
  title: string;
  /** The body: React children, or HTML as the legacy dialogs pass it. */
  children?: ReactNode;
  bodyHtml?: string;
  primaryLabel?: string;
  cancelLabel?: string;
  primaryDanger?: boolean;
  singleButton?: boolean;
  /** Classes added to the dialog after `add-project-dialog gg-dialog` (a view's own: `pr-dialog act-dialog`). */
  className?: string;
  onSubmit?: () => unknown;
  /** Cancel or Escape (not while busy): the parent stops rendering the dialog. */
  onCancel(): void;
  focusSelector?: string;
  modifierEnterOnly?: boolean;
  canSubmit?: () => boolean;
  onBusyCancel?: () => void;
  onIdle?: () => void;
}

export function FormDialog(props: FormDialogProps): ReactElement {
  const { title, children, bodyHtml, primaryLabel = 'OK', cancelLabel = 'Cancel', primaryDanger = false, singleButton = false, focusSelector, className } = props;
  const target = useOverlayTarget('dialog');
  const dialog = useRef<HTMLDivElement | null>(null);
  // null until the first submit: aria-busy is set from then on, as the legacy dialog does.
  const [busy, setBusyState] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const state = useRef({ busy: false, closed: false, disabled: [] as (HTMLInputElement | HTMLButtonElement)[] });
  const latest = useRef(props);
  latest.current = props;

  const setBusy = (on: boolean) => {
    state.current.busy = on;
    const el = dialog.current;
    if (el && on) {
      state.current.disabled = Array.from(el.querySelectorAll<HTMLInputElement | HTMLButtonElement>('input,select,textarea,button'))
        .filter(x => !x.disabled && !(latest.current.onBusyCancel && String(x.className).includes('gg-dialog-cancel')));
      for (const x of state.current.disabled) x.disabled = true;
    } else {
      for (const x of state.current.disabled) x.disabled = false;
      state.current.disabled = [];
    }
    setBusyState(on);
  };
  const cancel = () => {
    if (state.current.busy || state.current.closed) return;
    state.current.closed = true;
    latest.current.onCancel();
  };
  const submit = async () => {
    const { onSubmit, canSubmit, onIdle } = latest.current;
    if (state.current.busy || state.current.closed || !onSubmit || (canSubmit && !canSubmit())) return;
    setError(null);
    setBusy(true);
    try {
      await onSubmit();
    } catch (err) {
      if (!state.current.closed) setError(err && (err as Error).message ? (err as Error).message : String(err));
    } finally {
      if (!state.current.closed) {
        setBusy(false);
        if (onIdle) onIdle();
      }
    }
  };
  const actions = useRef({ cancel, submit });
  actions.current = { cancel, submit };

  useEffect(() => {
    const doc = target.document;
    const onKey = (e: KeyboardEvent) => {
      if (state.current.closed) return;
      if (state.current.busy) {
        if (e.key === 'Escape' && latest.current.onBusyCancel) { e.stopPropagation(); latest.current.onBusyCancel(); }
        return;
      }
      if (e.key === 'Escape') { e.stopPropagation(); actions.current.cancel(); return; }
      if (e.key === 'Enter' && isSubmitKey(e, latest.current.modifierEnterOnly)) {
        e.preventDefault();
        void actions.current.submit();
      }
    };
    doc.addEventListener('keydown', onKey, true);
    return () => doc.removeEventListener('keydown', onKey, true);
  }, [target.document]);

  useEffect(() => {
    state.current.closed = false;
    return () => { state.current.closed = true; };
  }, []);

  useEffect(() => {
    const el = dialog.current?.querySelector<HTMLElement>(focusSelector || 'input,select,textarea');
    if (el) { el.focus(); if ((el as HTMLInputElement).select) (el as HTMLInputElement).select(); }
    // The focus is given once, when the dialog opens.
  }, []); // eslint-disable-line

  return createPortal(
    <div className="add-project-overlay gg-dialog-overlay" data-react-owned="">
      <div className={`add-project-dialog gg-dialog${className ? ` ${className}` : ''}`} role="dialog" aria-modal="true" aria-busy={busy == null ? undefined : busy ? 'true' : 'false'} ref={dialog}>
        <h3>{title}</h3>
        {bodyHtml != null
          ? <div className="gg-dialog-body" dangerouslySetInnerHTML={{ __html: bodyHtml }} />
          : <div className="gg-dialog-body">{children}</div>}
        <div className="gg-dialog-error" role="alert" hidden={!error}>{error || ''}</div>
        <div className="add-project-actions">
          {singleButton ? null : (
            <button
              type="button"
              className="add-project-cancel-btn gg-dialog-cancel"
              onClick={() => { if (state.current.busy && latest.current.onBusyCancel) latest.current.onBusyCancel(); else cancel(); }}
            >{cancelLabel}</button>
          )}
          <button type="button" className={`add-project-add-btn gg-dialog-primary${primaryDanger ? ' gg-dialog-primary-danger' : ''}`} onClick={() => { void submit(); }}>
            {busy ? <span className="gg-dialog-spinner" aria-hidden="true" /> : null}{primaryLabel}
          </button>
        </div>
      </div>
    </div>,
    target.body,
  );
}

export interface ConfirmDestructiveProps {
  message: string;
  /** true on Continue, false on Cancel or Escape. */
  onResult(confirmed: boolean): void;
}

/** In-app Cancel/Continue confirmation, as confirmDestructive (form-dialog.ts). */
export function ConfirmDestructive({ message, onResult }: ConfirmDestructiveProps): ReactElement {
  const target = useOverlayTarget('dialog');
  const cancelBtn = useRef<HTMLButtonElement | null>(null);
  const closed = useRef(false);
  const latest = useRef(onResult);
  latest.current = onResult;
  const finish = (value: boolean) => {
    if (closed.current) return;
    closed.current = true;
    latest.current(value);
  };
  const finishRef = useRef(finish);
  finishRef.current = finish;

  useEffect(() => {
    const doc = target.document;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); finishRef.current(false); } };
    doc.addEventListener('keydown', onKey, true);
    return () => doc.removeEventListener('keydown', onKey, true);
  }, [target.document]);
  useEffect(() => { cancelBtn.current?.focus(); }, []);

  return createPortal(
    <div className="add-project-overlay gg-dialog-overlay gg-confirm-overlay" data-react-owned="">
      <div className="add-project-dialog gg-dialog gg-confirm-dialog" role="dialog" aria-modal="true">
        <h3>Are you sure?</h3>
        <div className="add-project-hint">{message}</div>
        <div className="add-project-actions">
          <button type="button" className="add-project-cancel-btn" ref={cancelBtn} onClick={() => finish(false)}>Cancel</button>
          <button type="button" className="add-project-add-btn gg-dialog-primary gg-dialog-primary-danger" onClick={() => finish(true)}>Continue</button>
        </div>
      </div>
    </div>,
    target.body,
  );
}
