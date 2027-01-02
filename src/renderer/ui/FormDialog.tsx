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
import type { ReactElement, ReactNode, RefObject } from 'react';
import { createPortal } from 'react-dom';
import { focusAndSelect, isSubmitKey } from './form-dialog';
import { useOverlayTarget } from './overlay-target';
import { saidOr } from '../views/git-graph/view-values';

export interface FormDialogProps {
  title: string;
  /** The body: React children, or HTML as the legacy dialogs pass it. */
  children?: ReactNode;
  bodyHtml?: string;
  primaryLabel?: string;
  cancelLabel?: string;
  primaryDanger?: boolean | undefined;
  singleButton?: boolean;
  /** Classes added to the dialog after `add-project-dialog gg-dialog` (a view's own: `pr-dialog act-dialog`). */
  className?: string;
  onSubmit?: (() => unknown) | undefined;
  /** Cancel or Escape (not while busy): the parent stops rendering the dialog. */
  onCancel(): void;
  focusSelector?: string | undefined;
  modifierEnterOnly?: boolean;
  canSubmit?: () => boolean;
  /** The primary button is shown off, and can still be reached: the body says why. `canSubmit` is what stops it. */
  isPrimaryOff?: boolean;
  onBusyCancel?: () => void;
  onIdle?: () => void;
}

/** What a submit and a cancel keep between renders, read by the listeners too. */
interface DialogState {
  busy: boolean;
  closed: boolean;
  /** The fields and buttons disabled while busy, enabled again after. */
  disabled: (HTMLInputElement | HTMLButtonElement)[];
  /** The one of them that had the focus, which a browser takes from a control that is disabled. */
  focused: HTMLElement | undefined;
}

/** While the primary action runs every field and button is disabled; an action that can be stopped keeps its Cancel. */
function disableFields(dialog: HTMLDivElement, state: DialogState, latest: RefObject<FormDialogProps>): void {
  state.disabled = Array.from(dialog.querySelectorAll<HTMLInputElement | HTMLButtonElement>('input,select,textarea,button')).filter((x) => !x.disabled && !(latest.current.onBusyCancel && x.className.includes('gg-dialog-cancel')));
  const active = dialog.ownerDocument.activeElement;
  state.focused = state.disabled.find((x) => x === active);
  for (const x of state.disabled) x.disabled = true;
}

/** The fields and buttons disabled while busy are enabled again, and the focus they lost is theirs again. */
function enableFields(state: DialogState): void {
  const { disabled, focused } = state;
  for (const x of disabled) x.disabled = false;
  if (focused && focused.ownerDocument.activeElement === focused.ownerDocument.body) focused.focus();
  state.disabled = [];
}

/** The dialog's busy and error states, its cancel and its submit. */
function useFormActions(dialog: RefObject<HTMLDivElement | null>, latest: RefObject<FormDialogProps>) {
  // null until the first submit: aria-busy is set from then on, as the legacy dialog does.
  const [busy, setBusyState] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const state = useRef<DialogState>({ busy: false, closed: false, disabled: [], focused: undefined });

  // Read through a call: the dialog may close while its action runs.
  const isClosed = (): boolean => state.current.closed;
  const setBusy = (on: boolean) => {
    state.current.busy = on;
    if (dialog.current && on) disableFields(dialog.current, state.current, latest);
    else enableFields(state.current);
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
      if (!isClosed()) setError(saidOr(err, String(err)));
    } finally {
      if (!isClosed()) {
        setBusy(false);
        if (onIdle) onIdle();
      }
    }
  };
  return { busy, error, state, cancel, submit };
}

/** The dialog's keys, heard in the window it is in: Escape and Enter. */
function useDialogKeys(doc: Document, latest: RefObject<FormDialogProps>, form: ReturnType<typeof useFormActions>): void {
  const { state } = form;
  const actions = useRef(form);
  actions.current = form;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (state.current.closed) return;
      if (state.current.busy) {
        if (e.key === 'Escape' && latest.current.onBusyCancel) {
          e.stopPropagation();
          latest.current.onBusyCancel();
        }
        return;
      }
      if (e.key === 'Escape') {
        e.stopPropagation();
        actions.current.cancel();
        return;
      }
      if (e.key === 'Enter' && isSubmitKey(e, latest.current.modifierEnterOnly)) {
        e.preventDefault();
        void actions.current.submit();
      }
    };
    doc.addEventListener('keydown', onKey, true);
    return () => doc.removeEventListener('keydown', onKey, true);
  }, [doc, latest, state]);

  useEffect(() => {
    // The one object for the life of the dialog.
    const kept = state.current;
    kept.closed = false;
    return () => {
      kept.closed = true;
    };
  }, [state]);
}

/** Cancel (left out of a dialog of one button) and the primary button, which spins while busy. */
function DialogButtons({
  props,
  latest,
  form,
}: Readonly<{
  props: FormDialogProps;
  latest: RefObject<FormDialogProps>;
  form: ReturnType<typeof useFormActions>;
}>): ReactElement {
  const { primaryLabel = 'OK', cancelLabel = 'Cancel', primaryDanger = false, singleButton = false, isPrimaryOff = false } = props;
  const { busy, state, cancel, submit } = form;
  return (
    <div className="add-project-actions">
      {singleButton ? null : (
        <button
          type="button"
          className="add-project-cancel-btn gg-dialog-cancel"
          onClick={() => {
            if (state.current.busy && latest.current.onBusyCancel) latest.current.onBusyCancel();
            else cancel();
          }}
        >
          {cancelLabel}
        </button>
      )}
      <button
        type="button"
        className={`add-project-add-btn gg-dialog-primary${primaryDanger ? ' gg-dialog-primary-danger' : ''}`}
        aria-disabled={isPrimaryOff || undefined}
        onClick={() => {
          void submit();
        }}
      >
        {busy ? <span className="gg-dialog-spinner" aria-hidden="true" /> : null}
        {primaryLabel}
      </button>
    </div>
  );
}

export function FormDialog(props: FormDialogProps): ReactElement {
  const { title, children, bodyHtml, focusSelector, className } = props;
  const target = useOverlayTarget('dialog');
  const dialog = useRef<HTMLDivElement | null>(null);
  const latest = useRef(props);
  latest.current = props;
  const form = useFormActions(dialog, latest);
  const { busy, error } = form;
  useDialogKeys(target.document, latest, form);

  useEffect(() => {
    const el = dialog.current?.querySelector<HTMLElement>(focusSelector || 'input,select,textarea');
    if (el) focusAndSelect(el);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the focus is given once, when the dialog opens: a new focusSelector does not move it
  }, []);

  const extra = className ? ` ${className}` : '';

  return createPortal(
    <div className="add-project-overlay gg-dialog-overlay" data-react-owned="">
      <div className={`add-project-dialog gg-dialog${extra}`} role="dialog" aria-modal="true" aria-busy={busy ?? undefined} ref={dialog}>
        <h3>{title}</h3>
        {/* nosemgrep: typescript.react.security.audit.react-dangerouslysetinnerhtml.react-dangerouslysetinnerhtml -- no view passes bodyHtml to this component: they give React children, which are escaped */}
        {bodyHtml != null ? <div className="gg-dialog-body" dangerouslySetInnerHTML={{ __html: bodyHtml }} /> : <div className="gg-dialog-body">{children}</div>}
        <div className="gg-dialog-error" role="alert" hidden={!error}>
          {error || ''}
        </div>
        <DialogButtons props={props} latest={latest} form={form} />
      </div>
    </div>,
    target.body,
  );
}

export interface ConfirmDestructiveProps {
  message: string;
  /** true on Continue, false on Cancel or Escape. */
  onResult: (confirmed: boolean) => void;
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
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        finishRef.current(false);
      }
    };
    doc.addEventListener('keydown', onKey, true);
    return () => doc.removeEventListener('keydown', onKey, true);
  }, [target.document]);
  useEffect(() => {
    cancelBtn.current?.focus();
  }, []);

  return createPortal(
    <div className="add-project-overlay gg-dialog-overlay gg-confirm-overlay" data-react-owned="">
      <div className="add-project-dialog gg-dialog gg-confirm-dialog" role="dialog" aria-modal="true">
        <h3>Are you sure?</h3>
        <div className="add-project-hint">{message}</div>
        <div className="add-project-actions">
          <button type="button" className="add-project-cancel-btn" ref={cancelBtn} onClick={() => finish(false)}>
            Cancel
          </button>
          <button type="button" className="add-project-add-btn gg-dialog-primary gg-dialog-primary-danger" onClick={() => finish(true)}>
            Continue
          </button>
        </div>
      </div>
    </div>,
    target.body,
  );
}
