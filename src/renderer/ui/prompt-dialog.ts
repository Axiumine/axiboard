// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A small modal with one text field: the typed twin of the old projects-view.js's
// showPromptDialog, which the pages import (React code uses <PromptDialog>,
// PromptDialog.tsx).
// Resolves the trimmed value, or null on Cancel, Escape or an empty field.
// A click on the backdrop does nothing: these hold typed work.
import { escapeAttr, escapeHtml } from './utils';
import { placeOverlay } from './overlay-target';
import { listenOnBothWindows } from '../views/sidebar/owner-document';

export interface PromptOptions {
  title: string;
  label?: string;
  value?: string;
  placeholder?: string;
  /** The primary button's label ('Save'). */
  confirm?: string;
  help?: string;
  /** The input's type ('text'). */
  type?: string;
  /** The input's min (a number field). */
  min?: string | number;
}

/** The dialog's inner HTML (the same markup the React dialog renders). */
export function promptDialogHtml({ title, label, value = '', placeholder = '', confirm = 'Save', help = '', type = 'text', min = '' }: PromptOptions): string {
  return `
      <h3>${escapeHtml(title)}</h3>
      ${label ? `<label class="new-project-label">${escapeHtml(label)}</label>` : ''}
      <div class="folder-input-row"><input type="${escapeAttr(type)}" id="ws-prompt-input" autocomplete="off" spellcheck="false" placeholder="${escapeAttr(placeholder)}" value="${escapeAttr(value)}"${min ? ` min="${escapeAttr(min)}"` : ''}></div>
      ${help ? `<div class="add-project-hint" style="margin-top:8px;">${escapeHtml(help)}</div>` : ''}
      <div class="add-project-actions">
        <button class="add-project-cancel-btn" type="button">Cancel</button>
        <button class="add-project-add-btn" type="button">${escapeHtml(confirm)}</button>
      </div>`;
}

/** A small modal with one text field. Resolves the trimmed value, or null on cancel. */
export function showPromptDialog(options: PromptOptions): Promise<string | null> {
  return new Promise(resolve => {
    const overlay = document.createElement('div');
    overlay.className = 'add-project-overlay';
    const dialog = document.createElement('div');
    dialog.className = 'add-project-dialog ws-prompt';
    dialog.innerHTML = promptDialogHtml(options);
    overlay.appendChild(dialog);
    placeOverlay(overlay, 'dialog');
    const input = dialog.querySelector('#ws-prompt-input') as HTMLInputElement;
    const finish = (result: string | null) => { overlay.remove(); stopKeys(); resolve(result); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') finish(null); if (e.key === 'Enter') finish(input.value.trim() || null); };
    const stopKeys = listenOnBothWindows('document', 'keydown', (e) => onKey(e as KeyboardEvent));
    (dialog.querySelector('.add-project-cancel-btn') as HTMLButtonElement).onclick = () => finish(null);
    (dialog.querySelector('.add-project-add-btn') as HTMLButtonElement).onclick = () => finish(input.value.trim() || null);
    input.focus();
    input.select();
  });
}
