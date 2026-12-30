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
import type { ReactElement, ReactNode, RefObject } from 'react';
import { flushSync } from 'react-dom';
import { present } from '../../../common/present';
import { fieldsIn, textOr } from '../../../common/unknown-values';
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

/** What the dialog resolves with: what submit gave, true for a bare "done", null when cancelled. */
type Outcome<T> = T | true | null;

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
  onFinish: (value: Outcome<T>) => void;
}

const FIRST_FIELD = 'input:not([type=hidden]):not([type=radio]):not([type=checkbox]):not([disabled]), select, textarea';

/** What was thrown, in words: its `message`, when it has one that says something, else itself. */
function errorOf(err: unknown): string {
  const said: unknown = fieldsIn(err).message || err;
  return String(said);
}

/** submit answered with a value to close with: undefined stands for a bare "done". */
const gave = <T,>(result: WtSubmitResult<T>): result is T => result !== undefined;

/** What the buttons and the error line show, and the refs that hold what was set last, read before React draws it. */
function useWtFormState(confirm: string) {
  const [error, setErrorText] = useState('');
  // As legacy: the confirm button's label and disabled flag are what was set last
  // (setConfirm while submitting shows its label over 'Working…').
  const [label, setLabelText] = useState(confirm);
  const [confirmOff, setConfirmOff] = useState(false);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const labelRef = useRef(confirm);
  const confirmOffRef = useRef(false);
  return {
    shown: { error, label, confirmOff, busy },
    set: { setErrorText, setLabelText, setConfirmOff, setBusy },
    busyRef,
    labelRef,
    confirmOffRef,
  };
}

type WtFormState = ReturnType<typeof useWtFormState>;

/** Apply state changes and commit them at once, so the DOM shows them when the call returns (as legacy's direct writes). */
type Now = (fn: () => void) => void;

interface WtFormUiParts {
  dialogRef: RefObject<HTMLDivElement | null>;
  confirmRef: RefObject<HTMLButtonElement | null>;
  state: WtFormState;
  now: Now;
}

/** What onReady and submit are given. */
function formUi({ dialogRef, confirmRef, state: { set, labelRef, confirmOffRef }, now }: WtFormUiParts): WtFormUi {
  return {
    get dialog() {
      return present(dialogRef.current, 'dialog');
    },
    get confirmBtn() {
      return present(confirmRef.current, 'confirm button');
    },
    setError(text) {
      now(() => set.setErrorText(text || ''));
    },
    setConfirm(next, on = true) {
      now(() => {
        if (next) {
          labelRef.current = next;
          set.setLabelText(next);
        }
        confirmOffRef.current = !on;
        set.setConfirmOff(!on);
      });
    },
  };
}

/** Close with what submit gave, unless it asks to stay open silently. */
function closeWith<T>(result: WtSubmitResult<T>, finish: (value: T | true) => void): void {
  if (result === false) return;
  finish(gave<T>(result) ? result : true);
}

interface Confirm<T> {
  state: WtFormState;
  now: Now;
  submit: () => WtSubmitResult<T> | Promise<WtSubmitResult<T>>;
  finish: (value: T | true) => void;
}

/** Confirm: submit, then stay open with the error it answers, stay open silently, or close with what it gave. */
async function confirmForm<T>({ state: { busyRef, labelRef, confirmOffRef, set }, now, submit, finish }: Confirm<T>): Promise<void> {
  if (busyRef.current || confirmOffRef.current) return;
  busyRef.current = true;
  const saved = labelRef.current;
  now(() => {
    set.setErrorText('');
    set.setBusy(true);
    confirmOffRef.current = true;
    set.setConfirmOff(true);
    labelRef.current = 'Working…';
    set.setLabelText('Working…');
  });
  let result: WtSubmitResult<T>;
  try {
    result = await submit();
  } catch (err) {
    result = { error: errorOf(err) };
  }
  busyRef.current = false;
  const error = result && typeof result === 'object' && 'error' in result && result.error ? textOr(result.error) : '';
  now(() => {
    set.setBusy(false);
    confirmOffRef.current = false;
    set.setConfirmOff(false);
    labelRef.current = saved;
    set.setLabelText(saved);
    if (error) set.setErrorText(error);
  });
  if (error) return;
  closeWith<T>(result, finish);
}

/** Escape, captured so nothing under the dialog sees it. */
function useEscapeCancel(cancel: () => void): void {
  useGlobalEvent(
    'document',
    'keydown',
    (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      cancel();
    },
    { capture: true },
  );
}

/** Run `fn` with `committing` set, so that what it changes is not flushed inside the commit. */
function whileCommitting(committing: RefObject<boolean>, fn: () => void): void {
  committing.current = true;
  try {
    fn();
  } finally {
    committing.current = false;
  }
}

/** The dialog's state and its two ways out: Cancel (and Escape) and confirm. */
function useWtForm<T>(props: WtFormDialogProps<T>) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const state = useWtFormState(props.confirm ?? 'Save');
  // Inside the first layout effect React is committing: no flushSync there.
  const committing = useRef(false);
  const now: Now = (fn) => {
    if (committing.current) fn();
    else flushSync(fn);
  };
  const finished = useRef(false);
  const ready = useRef(false);
  const latest = useRef(props);
  latest.current = props;

  const finish = (value: Outcome<T>): void => {
    if (finished.current) return;
    finished.current = true;
    latest.current.onFinish(value);
  };
  const cancel = (): void => {
    if (!state.busyRef.current) finish(null);
  };

  const ui = formUi({ dialogRef, confirmRef, state, now });
  const uiRef = useRef(ui);
  uiRef.current = ui;

  useEscapeCancel(cancel);

  // onReady once the body is in the page, then focus the first field (or Cancel).
  useLayoutEffect(() => {
    if (ready.current) return;
    ready.current = true;
    whileCommitting(committing, () => latest.current.onReady?.(uiRef.current));
    const dialog = dialogRef.current;
    if (dialog && !dialog.contains(activeElementInPage())) {
      (dialog.querySelector<HTMLElement>(FIRST_FIELD) || cancelRef.current)?.focus();
    }
  }, []);

  const onConfirm = (): Promise<void> => confirmForm<T>({ state, now, submit: () => latest.current.submit(uiRef.current), finish });

  return { dialogRef, confirmRef, cancelRef, ...state.shown, cancel, onConfirm };
}

export function WtFormDialog<T = unknown>(props: Readonly<WtFormDialogProps<T>>): ReactElement {
  const { title, html = '', body, danger = false, wide = false } = props;
  const { dialogRef, confirmRef, cancelRef, error, label, confirmOff, busy, cancel, onConfirm } = useWtForm(props);

  return (
    <div className="add-project-overlay">
      <div ref={dialogRef} className={`add-project-dialog ws-prompt wt-dialog${wide ? ' wt-dialog--wide' : ''}`} role="dialog" aria-modal="true">
        <h3>{title}</h3>
        {body === undefined ? <div className="wt-dialog-body" dangerouslySetInnerHTML={{ __html: html }} /> : <div className="wt-dialog-body">{body}</div>}
        <div className="wt-dialog-error" hidden={!error}>
          {error}
        </div>
        <div className="add-project-actions">
          <button ref={cancelRef} className="add-project-cancel-btn" type="button" disabled={busy} onClick={cancel}>
            Cancel
          </button>
          <button
            ref={confirmRef}
            className={`add-project-add-btn${danger ? ' wt-danger' : ''}`}
            type="button"
            disabled={confirmOff}
            onClick={() => {
              void onConfirm();
            }}
          >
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
export function wtFormDialog<T = unknown>(options: WtFormOptions<T>): Promise<Outcome<T>> {
  return new Promise((resolve) => {
    const container = document.createElement('div');
    // A container with no class: it stays in this page's body and brings nothing forward.
    appendToPageBody(container);
    const onFinish = (value: Outcome<T>): void => {
      unmountIsland(container);
      container.remove();
      resolve(value);
    };
    let ready: WtFormUi | null = null;
    mountIsland(
      container,
      <WtFormDialog<T>
        {...options}
        onReady={(ui) => {
          ready = ui;
        }}
        onFinish={onFinish}
      />,
      { sync: true },
    );
    const ui = ready as WtFormUi | null;
    if (ui && options.onReady) flushSync(() => options.onReady?.(ui));
  });
}
