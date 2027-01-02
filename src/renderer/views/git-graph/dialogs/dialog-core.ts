// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What every Git Graph dialog is made of: the types, the documented defaults, the
// reference-name checks, the action calls, the field markup and the dialog scaffold.
import { confirmDestructive, openFormDialog, type FormDialogHandle, type FormDialogOptions } from '../../../ui/form-dialog';
import { escapeAttr, escapeHtml } from '../../../ui/utils';
import { present } from '../../../../common/present';
import { hgDialog } from '../../git-workspace/vcs-words';
import type { GitGraphActionAnswer } from '../../../../common/ipc/types';

// --- Types ---

/** What window.api.runGitGraphAction resolves to: an `error` message, or the action's own result. */
export type ActionResult = GitGraphActionAnswer;

/** The identity and callbacks every dialog takes. */
export interface DialogContext {
  projectId?: string;
  folderPath?: string;
  /** Called once after a successful mutating call. */
  refresh?: () => void;
  /** This dialog's slice of GlobalPrefs.dialogDefaults. */
  defaults?: Record<string, unknown>;
  spaceSubstitution?: string;
}

export interface RemoteRef {
  name: string;
  url?: string;
  pushUrl?: string;
}
export type ParentHash = string | null | undefined;
export type Outcome = ActionResult | null;

export interface SelectOption {
  value: string;
  label: string;
}

// --- The defaults and the names of the references, which the phone app and the terminal take too ---

export { FORM_DEFAULTS as GIT_GRAPH_DIALOG_DEFAULTS, defaultsFor as gitGraphDefaultsFor } from '../../../../../shared/src/git-graph-form';
export { refNameError as gitGraphValidateRefName, substituteSpaces as gitGraphSubstituteSpaces } from '../../../../../shared/src/git-ref-name';

// Checkout Commit's "Always Accept" is deliberately session-only: a
// plain in-memory Map, never persisted, cleared by an app restart like any
// other module-level state.
export const gitGraphCheckoutAlwaysAccept = new Map<string, boolean>();
export function gitGraphCheckoutAlwaysAcceptKey(params: DialogContext): string {
  return `${params.projectId}\u0000${params.folderPath}`;
}

/**
 * Best-effort client-side subset of git-actions.js's REMOTE_NAME_RE: fast
 * feedback only, same non-authoritative role as gitGraphValidateRefName; the server re-validates every remote name it's given regardless.
 */
export function gitGraphValidateRemoteName(name: string): string | null {
  if (!name) return 'Name is required.';
  if (name.startsWith('-')) return 'Name cannot start with "-".';
  if (!/^[A-Za-z0-9._-]+$/.test(name)) return 'Name can only contain letters, digits, "." "_" and "-".';
  return null;
}

/**
 * In-app Cancel/Continue confirmation (never the browser's native confirm()).
 * Resolves true on Continue, false on Cancel or Escape. ui/form-dialog.ts's
 * confirmDestructive, under the name the pages call.
 */
export function gitGraphConfirmDestructive(message: string): Promise<boolean> {
  return confirmDestructive(message);
}

// --- Action-call helpers ---

const NO_ACTIONS = 'This build cannot run Git Graph actions yet.';

function canRunActions(): boolean {
  // No window at all (a plain Node run), or a page without the preload's api.
  const scope: { window?: Partial<Window> } = globalThis;
  return !!scope.window?.api?.runGitGraphAction;
}

export async function gitGraphRunDialogAction(params: DialogContext, actionId: string, actionParams?: unknown): Promise<ActionResult> {
  if (!canRunActions()) return { error: NO_ACTIONS };
  const result = await window.api.runGitGraphAction(params.projectId, params.folderPath, actionId, actionParams);
  if (!result) return { error: 'No response from the action.' };
  if (!result.error && typeof params.refresh === 'function') params.refresh();
  return result;
}

/** Runs the same actionId once per entry in `actionParamsList` (e.g. push to several remotes). */
export async function gitGraphRunDialogActionMulti(params: DialogContext, actionId: string, actionParamsList: readonly unknown[]): Promise<ActionResult> {
  const errors: string[] = [];
  let anyOk = false;
  for (const actionParams of actionParamsList) {
    const result = canRunActions() ? await window.api.runGitGraphAction(params.projectId, params.folderPath, actionId, actionParams) : { error: NO_ACTIONS };
    if (result && result.error) errors.push(result.error);
    else anyOk = true;
  }
  if (anyOk && typeof params.refresh === 'function') params.refresh();
  if (errors.length) return { error: errors.join('\n'), ok: anyOk };
  return { ok: true };
}

// --- Field markup helpers ---

export function gitGraphFieldText(id: string, label: string, value: string | null = '', placeholder: string | null = ''): string {
  return `<div class="gg-field"><label class="gg-field-label" for="${id}">${escapeHtml(label)}</label><input type="text" id="${id}" class="gg-field-input" value="${escapeAttr(value)}" placeholder="${escapeAttr(placeholder)}" autocomplete="off" spellcheck="false"></div>`;
}

export function gitGraphFieldTextarea(id: string, label: string, value: string | null = '', placeholder: string | null = ''): string {
  return `<div class="gg-field"><label class="gg-field-label" for="${id}">${escapeHtml(label)}</label><textarea id="${id}" class="gg-field-input" placeholder="${escapeAttr(placeholder)}">${escapeHtml(value)}</textarea></div>`;
}

export function gitGraphFieldCheckbox(id: string, label: string, checked?: boolean, hint?: string): string {
  const hintHtml = hint ? `<div class="gg-field-hint">${escapeHtml(hint)}</div>` : '';
  return `<div class="gg-field gg-field-checkbox"><label><input type="checkbox" id="${id}"${checked ? ' checked' : ''}> ${escapeHtml(label)}</label>${hintHtml}</div>`;
}

export function gitGraphFieldSelect(id: string, label: string, options?: readonly SelectOption[], selected?: string): string {
  const opts = (options || []).map((o) => `<option value="${escapeAttr(o.value)}"${o.value === selected ? ' selected' : ''}>${escapeHtml(o.label)}</option>`).join('');
  return `<div class="gg-field"><label class="gg-field-label" for="${id}">${escapeHtml(label)}</label><select id="${id}" class="gg-field-input">${opts}</select></div>`;
}

export function gitGraphFieldRemoteList(idPrefix: string, remotes?: readonly RemoteRef[], selectedNames?: readonly string[] | null): string {
  const selected = new Set(selectedNames || []);
  const row = (r: RemoteRef) => `<label class="gg-remote-row"><input type="checkbox" class="${idPrefix}-remote" value="${escapeAttr(r.name)}"${selected.has(r.name) ? ' checked' : ''}> ${escapeHtml(r.name)}</label>`;
  return `<div class="gg-remote-list">${(remotes || []).map(row).join('')}</div>`;
}

// --- Dialog scaffold ---

/** openFormDialog's handle, its functions as properties: every dialog takes them apart from it. */
export interface DialogHandle extends Pick<FormDialogHandle, 'overlay' | 'dialog'> {
  close: () => void;
  cancel: () => void;
  showError: (message: string) => void;
}

/**
 * One shared Enter/Escape/IME-composition handler backs every dialog here: a
 * composing Enter (isComposing, or the legacy keyCode 229 signal) never
 * submits, so confirming a CJK IME candidate can't spuriously trigger the
 * primary action; a plain Enter inside a <textarea> inserts a newline instead
 * of submitting unless Ctrl/Cmd is held. ui/form-dialog.ts's openFormDialog,
 * under the name the pages call.
 */
export function gitGraphOpenDialog(options: FormDialogOptions): DialogHandle {
  return openFormDialog(hgDialog(options));
}

// --- Small DOM helpers ---
/** The form control `selector` of a dialog, which its markup holds: a missing one fails. */
export const control = (root: ParentNode, selector: string): HTMLInputElement => present(root.querySelector<HTMLInputElement>(selector), selector);
export const checkedValues = (root: ParentNode, selector: string): string[] => Array.from(root.querySelectorAll<HTMLInputElement>(selector)).map((el) => el.value);
