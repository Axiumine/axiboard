// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What every Git Graph dialog is made of: the types, the documented defaults, the
// reference-name checks, the action calls, the field markup and the dialog scaffold.
import { confirmDestructive, openFormDialog, type FormDialogHandle, type FormDialogOptions } from '../../../ui/form-dialog';
import { escapeAttr, escapeHtml } from '../../../ui/utils';
import { present } from '../../../../common/present';
import { GIT_DIALOG_DEFAULTS as GIT_GRAPH_DIALOG_DEFAULTS } from '../../../../../shared/src/git-dialogs';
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

// --- Documented defaults (used whenever `params.defaults` omits a field) ---
// With the reference-name checks, in shared/src/git-dialogs.ts: Axiboard Server's dialogs start from them too.

export { GIT_DIALOG_DEFAULTS as GIT_GRAPH_DIALOG_DEFAULTS, substituteSpaces as gitGraphSubstituteSpaces, validateRefName as gitGraphValidateRefName, validateRemoteName as gitGraphValidateRemoteName } from '../../../../../shared/src/git-dialogs';

type DefaultsKey = Exclude<keyof typeof GIT_GRAPH_DIALOG_DEFAULTS, 'referenceInputSpaceSubstitution'>;

/** The defaults of one dialog, `overrides` (the user's preferences) on top. */
export function gitGraphDefaultsFor<K extends DefaultsKey>(key: K, overrides?: Record<string, unknown> | null): (typeof GIT_GRAPH_DIALOG_DEFAULTS)[K] {
  return { ...GIT_GRAPH_DIALOG_DEFAULTS[key], ...overrides };
}

// Checkout Commit's "Always Accept" is deliberately session-only: a
// plain in-memory Map, never persisted, cleared by an app restart like any
// other module-level state.
export const gitGraphCheckoutAlwaysAccept = new Map<string, boolean>();
export function gitGraphCheckoutAlwaysAcceptKey(params: DialogContext): string {
  return `${params.projectId}\u0000${params.folderPath}`;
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
export async function gitGraphRunDialogActionMulti(params: DialogContext, actionId: string, actionParamsList: unknown[]): Promise<ActionResult> {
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

export function gitGraphFieldSelect(id: string, label: string, options?: SelectOption[], selected?: string): string {
  const opts = (options || []).map((o) => `<option value="${escapeAttr(o.value)}"${o.value === selected ? ' selected' : ''}>${escapeHtml(o.label)}</option>`).join('');
  return `<div class="gg-field"><label class="gg-field-label" for="${id}">${escapeHtml(label)}</label><select id="${id}" class="gg-field-input">${opts}</select></div>`;
}

export function gitGraphFieldRemoteList(idPrefix: string, remotes?: RemoteRef[], selectedNames?: string[] | null): string {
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
export const spaceModeOf = (params: DialogContext): string => params.spaceSubstitution || GIT_GRAPH_DIALOG_DEFAULTS.referenceInputSpaceSubstitution;
export const parentOptions = (parents: ParentHash[]): SelectOption[] => parents.map((p, i) => ({ value: String(i + 1), label: `${i + 1}. ${(p || '').slice(0, 8)}` }));
export const SQUASH_FORMATS: SelectOption[] = [
  { value: 'default', label: 'Default' },
  { value: 'git-squash-msg', label: 'Git SQUASH_MSG' },
];
