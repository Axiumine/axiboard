// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The confirmation dialog of the Actions pages: gitGraphOpenDialog's markup and
// behaviour (the primary button spins while its action runs, a failure shows
// its message and leaves the dialog open, Escape cancels, Enter submits).
import * as React from 'react';
import { OverlayPortal } from '../../../ui/overlay-target';
import { listenOnBothWindows } from '../../sidebar/owner-document';
import { elementOf } from '../../../ui/event-target';

export interface DialogProps {
  title: string;
  children: React.ReactNode;
  primaryLabel: string;
  cancelLabel?: string;
  danger?: boolean;
  focusSelector?: string;
  /** Runs when the primary button (or Enter) is used; a throw shows its message. */
  onSubmit(dialog: HTMLElement): Promise<void>;
  onCancel(): void;
}

export interface DialogHandle {
  submit(): void;
}

/** A key that an input method owns: composing, or keyCode 229, which is the signal of a keydown whose isComposing is not set. */
const imeOwnsKey = (e: KeyboardEvent): boolean => e.isComposing || (e as { keyCode?: number }).keyCode === 229;

interface Keys {
  readonly dialogRef: React.RefObject<HTMLDivElement | null>;
  readonly busyRef: React.RefObject<boolean>;
  readonly latest: React.RefObject<DialogProps>;
  readonly submit: () => Promise<void>;
  readonly focusSelector: string;
}

/** Escape cancels and Enter submits, in both windows; the dialog takes the focus. */
function useDialogKeys({ dialogRef, busyRef, latest, submit, focusSelector }: Keys): void {
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (busyRef.current) return;
      if (e.key === 'Escape') {
        e.stopPropagation();
        latest.current.onCancel();
        return;
      }
      if (e.key === 'Enter') {
        if (imeOwnsKey(e)) return;
        if (elementOf(e.target)?.tagName === 'TEXTAREA' && !(e.metaKey || e.ctrlKey)) return;
        e.preventDefault();
        void submit();
      }
    };
    const stopKeys = listenOnBothWindows('document', 'keydown', onKey, { capture: true });
    const toFocus = dialogRef.current?.querySelector<HTMLElement & { select?: () => void }>(focusSelector);
    if (toFocus) {
      toFocus.focus();
      toFocus.select?.();
    }
    return stopKeys;
  }, [focusSelector, submit, dialogRef, busyRef, latest]);
}

/** The action of the primary button (or Enter): busy while it runs, its message when it fails. */
function useSubmit(dialogRef: React.RefObject<HTMLDivElement | null>, latest: React.RefObject<DialogProps>) {
  const [busy, setBusy] = React.useState(false);
  const [used, setUsed] = React.useState(false); // legacy sets aria-busy only once an action has run
  const [error, setError] = React.useState('');
  const busyRef = React.useRef(false);

  const submit = React.useCallback(async () => {
    const dialog = dialogRef.current;
    if (busyRef.current || !dialog) return;
    setError('');
    busyRef.current = true;
    setBusy(true);
    setUsed(true);
    try {
      await latest.current.onSubmit(dialog);
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : String(err));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, [dialogRef, latest]);
  return { busy, used, error, busyRef, submit };
}

interface ActionsProps {
  busy: boolean;
  danger: boolean;
  cancelLabel: string;
  primaryLabel: string;
  onCancelClick: () => void;
  onPrimaryClick: () => void;
}

function DialogActions({ busy, danger, cancelLabel, primaryLabel, onCancelClick, onPrimaryClick }: Readonly<ActionsProps>): React.ReactElement {
  return (
    <div className="add-project-actions">
      <button type="button" className="add-project-cancel-btn gg-dialog-cancel" disabled={busy} onClick={onCancelClick}>
        {cancelLabel}
      </button>
      <button type="button" className={`add-project-add-btn gg-dialog-primary${danger ? ' gg-dialog-primary-danger' : ''}`} disabled={busy} onClick={onPrimaryClick}>
        {busy ? <span className="gg-dialog-spinner" aria-hidden="true" /> : null}
        {primaryLabel}
      </button>
    </div>
  );
}

export const ConfirmDialog = React.forwardRef<DialogHandle, DialogProps>(function ConfirmDialog(props, ref) {
  const { title, children, primaryLabel, cancelLabel = 'Cancel', danger = false, focusSelector = '.gg-dialog-cancel', onCancel } = props;
  const dialogRef = React.useRef<HTMLDivElement>(null);
  const latest = React.useRef(props);
  latest.current = props;
  const { busy, used, error, busyRef, submit } = useSubmit(dialogRef, latest);
  React.useImperativeHandle(
    ref,
    () => ({
      submit: () => {
        void submit();
      },
    }),
    [submit],
  );

  useDialogKeys({ dialogRef, busyRef, latest, submit, focusSelector });

  return (
    <OverlayPortal kind="dialog">
      <div className="add-project-overlay gg-dialog-overlay" data-react-owned="">
        <div className="add-project-dialog gg-dialog pr-dialog act-dialog" role="dialog" aria-modal="true" aria-busy={used ? (busy ? 'true' : 'false') : undefined} ref={dialogRef}>
          <h3>{title}</h3>
          <div className="gg-dialog-body">{children}</div>
          <div className="gg-dialog-error" role="alert" hidden={!error}>
            {error}
          </div>
          <DialogActions
            busy={busy}
            danger={danger}
            cancelLabel={cancelLabel}
            primaryLabel={primaryLabel}
            onCancelClick={() => {
              if (!busyRef.current) onCancel();
            }}
            onPrimaryClick={() => {
              void submit();
            }}
          />
        </div>
      </div>
    </OverlayPortal>
  );
});
