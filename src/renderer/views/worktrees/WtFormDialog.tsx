// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Worktrees tab's modal form (wtFormDialog),
// in the style of the other project dialogs: Escape and Cancel close it, a click
// on the backdrop does nothing. submit(ui) runs on confirm and returns { error }
// to stay open and show it, false to stay open silently, or anything else to
// close and resolve with it (true for undefined). Resolves null when cancelled.
// The body is React elements (`body`) or an HTML string the caller builds (as
// legacy, `html`); submit and onReady read it through ui.dialog; the shell around
// it is React.
import { useLayoutEffect, useRef, useState } from 'react';
import type { ReactElement, ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { present } from '../../../common/present';
import { mountIsland, unmountIsland } from '../../app/mount';
import { appendToPageBody } from '../../ui/overlay-target';
import { activeElementInPage, useGlobalEvent } from '../sidebar/owner-document';

/** What onReady and submit are given. */
export interface WtFormUi {
  dialog: HTMLElement;
  confirmBtn: HTMLButtonElement;
  /** Show an error under the form; empty hides it. */
  setError(text?: string): void;
  /** Change the confirm button's label (when given) and whether it can be pressed. */
  setConfirm(label?: string | null, enabled?: boolean): void;
}

/** What submit returns: { error } to stay open, false to stay open silently, else the value the dialog resolves with. */
export type WtSubmitResult<T> = T | { error: string } | false | undefined;

export interface WtFormOptions<T = unknown> {
  title: string;
  /** The form's markup, trusted as legacy trusts it (callers escape what they put in); `body` is the same as React elements. */
  html?: string;
  body?: ReactNode;
  confirm?: string;
  danger?: boolean;
  wide?: boolean;
  onReady?: (ui: WtFormUi) => void;
  submit: (ui: WtFormUi) => WtSubmitResult<T> | Promise<WtSubmitResult<T>>;
}

export interface WtFormDialogProps<T = unknown> extends WtFormOptions<T> {
  /** Called once with what the dialog resolves with (null when cancelled). */
  onFinish: (value: T | true | null) => void;
}

const FIRST_FIELD = 'input:not([type=hidden]):not([type=radio]):not([type=checkbox]):not([disabled]), select, textarea';

function errorOf(err: unknown): string {
  if (err && typeof err === 'object' && 'message' in err && (err as { message?: unknown }).message) return String((err as { message: unknown }).message);
  return String(err);
}

/** submit answered with a value to close with: undefined stands for a bare "done". */
const gave = <T,>(result: WtSubmitResult<T>): result is T => result !== undefined;

export function WtFormDialog<T = unknown>(props: WtFormDialogProps<T>): ReactElement {
  const { title, html = '', body, confirm = 'Save', danger = false, wide = false } = props;
  const dialogRef = useRef<HTMLDivElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const [error, setErrorText] = useState('');
  // As legacy: the confirm button's label and disabled flag are what was set last
  // (setConfirm while submitting shows its label over 'Working…').
  const [label, setLabelText] = useState(confirm);
  const [confirmOff, setConfirmOff] = useState(false);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const labelRef = useRef(confirm);
  const confirmOffRef = useRef(false);
  // Inside the first layout effect React is committing: no flushSync there.
  const committing = useRef(false);
  /** Apply state changes and commit them at once, so the DOM shows them when the call returns (as legacy's direct writes). */
  const now = (fn: () => void): void => { if (committing.current) fn(); else flushSync(fn); };
  const finished = useRef(false);
  const ready = useRef(false);
  const latest = useRef(props);
  latest.current = props;

  const finish = (value: T | true | null): void => {
    if (finished.current) return;
    finished.current = true;
    latest.current.onFinish(value);
  };

  const ui: WtFormUi = {
    get dialog() { return present(dialogRef.current, 'dialog'); },
    get confirmBtn() { return present(confirmRef.current, 'confirm button'); },
    setError(text) { now(() => setErrorText(text || '')); },
    setConfirm(next, on = true) {
      now(() => {
        if (next) { labelRef.current = next; setLabelText(next); }
        confirmOffRef.current = !on;
        setConfirmOff(!on);
      });
    },
  };
  const uiRef = useRef(ui);
  uiRef.current = ui;

  // Escape, captured so nothing under the dialog sees it.
  useGlobalEvent('document', 'keydown', (event: KeyboardEvent) => {
    if (event.key !== 'Escape') return;
    event.stopPropagation();
    if (!busyRef.current) finish(null);
  }, { capture: true });

  // onReady once the body is in the page, then focus the first field (or Cancel).
  useLayoutEffect(() => {
    if (ready.current) return;
    ready.current = true;
    committing.current = true;
    try { latest.current.onReady?.(uiRef.current); } finally { committing.current = false; }
    const dialog = dialogRef.current;
    if (dialog && !dialog.contains(activeElementInPage())) {
      (dialog.querySelector<HTMLElement>(FIRST_FIELD) || cancelRef.current)?.focus();
    }
  }, []);

  const onConfirm = async (): Promise<void> => {
    if (busyRef.current || confirmOffRef.current) return;
    busyRef.current = true;
    const saved = labelRef.current;
    now(() => {
      setErrorText('');
      setBusy(true);
      confirmOffRef.current = true;
      setConfirmOff(true);
      labelRef.current = 'Working…';
      setLabelText('Working…');
    });
    let result: WtSubmitResult<T>;
    try { result = await latest.current.submit(uiRef.current); } catch (err) { result = { error: errorOf(err) }; }
    busyRef.current = false;
    const error = result && typeof result === 'object' && 'error' in result && result.error ? String(result.error) : '';
    now(() => {
      setBusy(false);
      confirmOffRef.current = false;
      setConfirmOff(false);
      labelRef.current = saved;
      setLabelText(saved);
      if (error) setErrorText(error);
    });
    if (error) return;
    if (result === false) return;
    finish(gave<T>(result) ? result : true);
  };

  return (
    <div className="add-project-overlay">
      <div ref={dialogRef} className={`add-project-dialog ws-prompt wt-dialog${wide ? ' wt-dialog--wide' : ''}`} role="dialog" aria-modal="true">
        <h3>{title}</h3>
        {body === undefined ? <div className="wt-dialog-body" dangerouslySetInnerHTML={{ __html: html }} /> : <div className="wt-dialog-body">{body}</div>}
        <div className="wt-dialog-error" hidden={!error}>{error}</div>
        <div className="add-project-actions">
          <button ref={cancelRef} className="add-project-cancel-btn" type="button" disabled={busy} onClick={() => { if (!busyRef.current) finish(null); }}>Cancel</button>
          <button ref={confirmRef} className={`add-project-add-btn${danger ? ' wt-danger' : ''}`} type="button" disabled={confirmOff} onClick={() => { void onConfirm(); }}>
            {label}
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Open the dialog in the page's body, as legacy does; resolves when it closes.
 * onReady runs once the dialog is on the page, after the first render has
 * committed and inside a flushSync of its own, so what it changes (setConfirm,
 * setError, a React root it mounts into the body) is in the DOM when it returns.
 */
export function wtFormDialog<T = unknown>(options: WtFormOptions<T>): Promise<T | true | null> {
  return new Promise((resolve) => {
    const container = document.createElement('div');
    // A container with no class: it stays in this page's body and brings nothing forward.
    appendToPageBody(container);
    const onFinish = (value: T | true | null): void => {
      unmountIsland(container);
      container.remove();
      resolve(value);
    };
    let ready: WtFormUi | null = null;
    mountIsland(container, <WtFormDialog<T> {...options} onReady={(ui) => { ready = ui; }} onFinish={onFinish} />, { sync: true });
    const ui = ready as WtFormUi | null;
    if (ui && options.onReady) flushSync(() => options.onReady?.(ui));
  });
}
