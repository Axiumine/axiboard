// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The question before a project is removed: what stays, what is deleted with it,
// and the word to type. What its agents did can be downloaded from here first.
import { present } from '../../../common/present';
import { escapeHtml } from '../../ui/utils';
import { showHistoryDialog } from '../activity/HistoryDialog';
import type { FlowProject, GitGraphDialogHandle, GitGraphDialogOptions } from './flows-env';

/** A project is removed only once "delete" is typed, so it is never one click away. */
export const REMOVE_PROJECT_WORD = 'delete';

/** Whether what was typed confirms a removal: the word, in any case, spaces around it ignored. */
export function isRemoveProjectWord(value: unknown): boolean {
  return typeof value === 'string' && value.trim().toLowerCase() === REMOVE_PROJECT_WORD;
}

const bodyHtml = (
  root: string,
): string => `<p class="ws-remove-text">The folder <span class="mono">${escapeHtml(root)}</span> and all its sessions stay on disk, and the plan is saved there in files. What Axiboard keeps of the project is deleted: its tracks and schedules, the activity of its agents and the jobs of its software factory.</p>
        <p class="ws-remove-text"><button type="button" class="ws-ghost ws-ghost--sm" id="ws-remove-history">Download the history…</button></p>
        <label class="new-project-label" for="ws-remove-word">Type <strong>${REMOVE_PROJECT_WORD}</strong> to confirm</label>
        <div class="folder-input-row"><input type="text" id="ws-remove-word" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="${REMOVE_PROJECT_WORD}" aria-label="Type ${REMOVE_PROJECT_WORD} to confirm"></div>`;

/** Asks; resolves true once the user typed the word and confirmed. */
export function askRemoveProject(openDialog: (options: GitGraphDialogOptions) => GitGraphDialogHandle, project: FlowProject): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    let input: HTMLInputElement | null = null;
    const handle = openDialog({
      title: `Remove ${project.name} from Axiboard?`,
      bodyHtml: bodyHtml(project.root || ''),
      primaryLabel: 'Remove project',
      primaryDanger: true,
      focusSelector: '#ws-remove-word',
      onSubmit: () => {
        if (!isRemoveProjectWord(input?.value)) return Promise.reject(new Error(`Type ${REMOVE_PROJECT_WORD} to remove the project.`));
        handle.close();
        resolve(true);
        return undefined;
      },
      onCancel: () => resolve(false),
    });
    const field = present(handle.dialog.querySelector<HTMLInputElement>('#ws-remove-word'), '#ws-remove-word');
    input = field;
    const primary = present(handle.dialog.querySelector<HTMLButtonElement>('.gg-dialog-primary'), '.gg-dialog-primary');
    const sync = (): void => {
      primary.disabled = !isRemoveProjectWord(field.value);
    };
    field.addEventListener('input', sync);
    sync();
    const history = present(handle.dialog.querySelector<HTMLButtonElement>('#ws-remove-history'), '#ws-remove-history');
    // In its place, not over it: the keys that confirm one dialog would confirm the other too.
    history.addEventListener('click', () => {
      handle.close();
      resolve(false);
      showHistoryDialog(project.id);
    });
  });
}
