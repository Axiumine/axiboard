// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The app's form dialog and its Cancel/Continue confirmation: the scaffold the
// Git Graph, the pull requests, the commit dialog and the project flows open
// their forms in, and gitGraphConfirmDestructive, with the markup
// (add-project-overlay, gg-dialog...), keys (Escape cancels, Enter submits
// outside a textarea and an IME composition) and busy/error states they had in
// git-graph-dialogs.js. views/git-graph/dialogs/dialogs.ts publishes them
// under their old global names (gitGraphOpenDialog, gitGraphConfirmDestructive).
// React code uses <FormDialog> and <ConfirmDestructive> (FormDialog.tsx).
import { escapeHtml } from './utils';
import { placeOverlay } from './overlay-target';
import { listenOnBothWindows } from '../views/sidebar/owner-document';
import { present } from '../../common/present';
import type { Optional } from '../../common/maybe';
import { elementOf } from './event-target';
import { saidOr } from '../views/git-graph/view-values';

export interface FormDialogOptions {
  title: string;
  /** The body's HTML (fields from the gg-field helpers, a hint…). */
  bodyHtml: string;
  primaryLabel?: string;
  cancelLabel?: string;
  primaryDanger?: boolean;
  /** Only the primary button. */
  singleButton?: boolean;
  /** Runs on the primary button or Enter; a throw shows its message and enables the dialog again. */
  onSubmit?: () => unknown;
  onCancel?: () => void;
  /** What gets the focus ('input,select,textarea'). */
  focusSelector?: string;
  /** Enter submits only with Cmd/Ctrl. */
  modifierEnterOnly?: boolean;
  canSubmit?: () => boolean;
  /** While busy, Escape and Cancel call this (an action that can be stopped). */
  onBusyCancel?: () => void;
  /** After a submit that left the dialog open. */
  onIdle?: () => void;
}

export interface FormDialogHandle {
  overlay: HTMLDivElement;
  dialog: HTMLDivElement;
  close(): void;
  cancel(): void;
  showError(message: string): void;
}

/** The dialog's inner HTML (what <FormDialog> renders too). */
export function formDialogHtml({ title, bodyHtml, primaryLabel = 'OK', cancelLabel = 'Cancel', primaryDanger = false, singleButton = false }: FormDialogOptions): string {
  return `
    <h3>${escapeHtml(title)}</h3>
    <div class="gg-dialog-body">${bodyHtml}</div>
    <div class="gg-dialog-error" role="alert" hidden></div>
    <div class="add-project-actions">
      ${singleButton ? '' : `<button type="button" class="add-project-cancel-btn gg-dialog-cancel">${escapeHtml(cancelLabel)}</button>`}
      <button type="button" class="add-project-add-btn gg-dialog-primary${primaryDanger ? ' gg-dialog-primary-danger' : ''}">${escapeHtml(primaryLabel)}</button>
    </div>`;
}

/** Should this keydown submit the dialog (Enter, not composing, Cmd/Ctrl where needed, not a textarea's newline)? */
export function isSubmitKey(e: KeyboardEvent, modifierEnterOnly = false): boolean {
  if (e.key !== 'Enter') return false;
  // keyCode 229 is how Safari and Chromium mark the Enter that ends an IME composition: no other event field says it.
  // noinspection JSDeprecatedSymbols
  // eslint-disable-next-line @typescript-eslint/no-deprecated, sonarjs/deprecation -- only keyCode 229 marks the Enter that ends a composition where isComposing is already false
  if (e.isComposing || e.keyCode === 229) return false;
  const chorded = e.metaKey || e.ctrlKey;
  if (modifierEnterOnly && !chorded) return false;
  // Without Cmd/Ctrl, Enter in a textarea is a new line.
  return chorded || elementOf(e.target)?.tagName !== 'TEXTAREA';
}

/** Whether `el` is a field whose text can be selected: by what it has, a detached window's classes are not this one's. */
const canSelect = (el: Element): el is Element & { select(): void } => 'select' in el && typeof el.select === 'function';

/** The focus on `el`, with its text selected when it has one. */
export function focusAndSelect(el: HTMLElement): void {
  el.focus();
  if (canSelect(el)) el.select();
}

/** The overlay and the dialog of `options`, put in the window the user is in. */
function placeFormDialog(options: FormDialogOptions): { overlay: HTMLDivElement; dialog: HTMLDivElement } {
  const overlay = document.createElement('div');
  overlay.className = 'add-project-overlay gg-dialog-overlay';
  const dialog = document.createElement('div');
  dialog.className = 'add-project-dialog gg-dialog';
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');
  // eslint-disable-next-line no-unsanitized/property -- formDialogHtml escapes the title and the labels; the body is markup its caller composed, its text escaped there (escapeHtml, the gg-field helpers)
  dialog.innerHTML = formDialogHtml(options);
  overlay.appendChild(dialog);
  placeOverlay(overlay, 'dialog');
  return { overlay, dialog };
}

const errorLine = (dialog: HTMLDivElement): HTMLElement => present(dialog.querySelector<HTMLElement>('.gg-dialog-error'), 'error line');

function showDialogError(dialog: HTMLDivElement, message: string): void {
  const err = errorLine(dialog);
  err.textContent = message;
  err.hidden = false;
}

function hideDialogError(dialog: HTMLDivElement): void {
  const err = errorLine(dialog);
  err.textContent = '';
  err.hidden = true;
}

/**
 * While the primary action runs every field and button is disabled and the primary button spins; when it fails the
 * dialog shows the error and is enabled again, so it can be retried.
 */
function busyToggle(dialog: HTMLDivElement, primaryBtn: HTMLButtonElement, primaryLabel: string, onBusyCancel: FormDialogOptions['onBusyCancel']): (on: boolean) => void {
  const primaryHtml = escapeHtml(primaryLabel);
  let disabledWhileBusy: (HTMLInputElement | HTMLButtonElement)[] = [];
  return (on) => {
    dialog.setAttribute('aria-busy', on ? 'true' : 'false');
    if (on) {
      // An action that can be stopped (onBusyCancel) keeps its Cancel button.
      disabledWhileBusy = Array.from(dialog.querySelectorAll<HTMLInputElement | HTMLButtonElement>('input,select,textarea,button')).filter((el) => !el.disabled && !(onBusyCancel && el.className.includes('gg-dialog-cancel')));
      for (const el of disabledWhileBusy) el.disabled = true;
      // eslint-disable-next-line no-unsanitized/property -- the label is escaped above, the rest is written here
      primaryBtn.innerHTML = `<span class="gg-dialog-spinner" aria-hidden="true"></span>${primaryHtml}`;
    } else {
      for (const el of disabledWhileBusy) el.disabled = false;
      disabledWhileBusy = [];
      // eslint-disable-next-line no-unsanitized/property -- the label, escaped above
      primaryBtn.innerHTML = primaryHtml;
    }
  };
}

/** What an open dialog keeps: whether it closed, and whether its action runs. */
interface DialogState {
  closed: boolean;
  busy: boolean;
}

/** Whether the dialog has closed: read through a call, as it may close while its action runs. */
const isClosed = (state: DialogState): boolean => state.closed;

/** The primary action: run once at a time, its failure shown in the dialog. */
function submitter(state: DialogState, dialog: HTMLDivElement, options: FormDialogOptions, setBusy: (on: boolean) => void): () => Promise<void> {
  const { onSubmit, canSubmit, onIdle } = options;
  return async () => {
    if (state.busy || state.closed || !onSubmit || (canSubmit && !canSubmit())) return;
    hideDialogError(dialog);
    setBusy(true);
    try {
      await onSubmit();
    } catch (err) {
      if (!isClosed(state)) showDialogError(dialog, saidOr(err, String(err)));
    } finally {
      if (!isClosed(state)) {
        setBusy(false);
        if (onIdle) onIdle();
      }
    }
  };
}

/** The dialog's keys: Escape and Enter. */
function dialogKeys(state: DialogState, options: FormDialogOptions, cancel: () => void, submit: () => Promise<void>): (e: KeyboardEvent) => void {
  const { modifierEnterOnly = false, onBusyCancel } = options;
  return (e) => {
    if (state.closed) return;
    // A confirmation opened by the running action answers its own keys.
    if (state.busy) {
      if (e.key === 'Escape' && onBusyCancel) {
        e.stopPropagation();
        onBusyCancel();
      }
      return;
    }
    if (e.key === 'Escape') {
      e.stopPropagation();
      cancel();
      return;
    }
    if (e.key === 'Enter') {
      if (!isSubmitKey(e, modifierEnterOnly)) return;
      // A key handed to the listener by hand may have no preventDefault.
      const event: Optional<Pick<KeyboardEvent, 'preventDefault'>> = e;
      event.preventDefault?.();
      // A key still held from the dialog before answers nothing here.
      if (!e.repeat) void submit();
    }
  };
}

export function openFormDialog(options: FormDialogOptions): FormDialogHandle {
  const { primaryLabel = 'OK', onCancel, focusSelector, onBusyCancel } = options;
  const { overlay, dialog } = placeFormDialog(options);

  const state: DialogState = { closed: false, busy: false };
  function close() {
    if (state.closed) return;
    state.closed = true;
    overlay.remove();
    stopKeys();
  }
  function cancel() {
    if (state.busy) return;
    close();
    if (onCancel) onCancel();
  }

  const primaryBtn = present(dialog.querySelector<HTMLButtonElement>('.gg-dialog-primary'), 'primary button');
  const toggleFields = busyToggle(dialog, primaryBtn, primaryLabel, onBusyCancel);
  const submit = submitter(state, dialog, options, (on) => {
    state.busy = on;
    toggleFields(on);
  });
  const stopKeys = listenOnBothWindows('document', 'keydown', dialogKeys(state, options, cancel, submit), { capture: true });

  const cancelBtn = dialog.querySelector<HTMLButtonElement>('.gg-dialog-cancel');
  if (cancelBtn)
    cancelBtn.onclick = () => {
      if (state.busy && onBusyCancel) onBusyCancel();
      else cancel();
    };
  primaryBtn.onclick = () => {
    void submit();
  };

  const toFocus = dialog.querySelector<HTMLElement>(focusSelector || 'input,select,textarea');
  if (toFocus) focusAndSelect(toFocus);

  return { overlay, dialog, close, cancel, showError: (message) => showDialogError(dialog, message) };
}

/** Whether the primary button was picked. */
export function askInDialog(options: FormDialogOptions, act: () => unknown = () => {}): Promise<boolean> {
  return new Promise((resolve) => {
    const dialog = openFormDialog({
      ...options,
      onSubmit: async () => {
        dialog.close();
        await act();
        resolve(true);
      },
      onCancel: () => resolve(false),
    });
  });
}

/**
 * In-app Cancel/Continue confirmation (never the native confirm(), which
 * cannot be styled or answer Escape the same way). Resolves true on Continue,
 * false on Cancel or Escape.
 */
export function confirmDestructive(message: string): Promise<boolean> {
  if (typeof document === 'undefined') return Promise.resolve(true);
  return new Promise((resolve) => {
    const overlay = document.createElement('div');
    overlay.className = 'add-project-overlay gg-dialog-overlay gg-confirm-overlay';
    const dialog = document.createElement('div');
    dialog.className = 'add-project-dialog gg-dialog gg-confirm-dialog';
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    // eslint-disable-next-line no-unsanitized/property -- the only text from outside, the message, is escaped
    dialog.innerHTML = `
      <h3>Are you sure?</h3>
      <div class="add-project-hint">${escapeHtml(message)}</div>
      <div class="add-project-actions">
        <button type="button" class="add-project-cancel-btn">Cancel</button>
        <button type="button" class="add-project-add-btn gg-dialog-primary gg-dialog-primary-danger">Continue</button>
      </div>`;
    overlay.appendChild(dialog);
    placeOverlay(overlay, 'dialog');
    let closed = false;
    function finish(value: boolean) {
      if (closed) return;
      closed = true;
      overlay.remove();
      stopKeys();
      resolve(value);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.stopPropagation();
        finish(false);
      }
    }
    const stopKeys = listenOnBothWindows('document', 'keydown', onKey, { capture: true });
    const cancelBtn = present(dialog.querySelector<HTMLButtonElement>('.add-project-cancel-btn'), 'Cancel');
    cancelBtn.onclick = () => finish(false);
    present(dialog.querySelector<HTMLButtonElement>('.add-project-add-btn'), 'Continue').onclick = () => finish(true);
    cancelBtn.focus();
  });
}
