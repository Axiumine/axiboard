// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Saving an Overview that was composed: what was changed somewhere else meanwhile is asked about.
import { isChanged, loadFound, rebased, type Edit } from '@axiboard/shared/overview/edit';
import { followCommon, saveEdit, type LayoutPort } from '@axiboard/shared/overview/edit-save';
import { CHANGED_ELSEWHERE, CHANGED_HINT, editName, followText } from '@axiboard/shared/overview/edit-words';
import { messageOf, type Shell } from '../../ui/hooks';
import type { Link } from '../../link/link';

export interface Saving {
  readonly projectId: string;
  readonly edit: Edit;
  readonly set: (edit: Edit) => void;
  readonly onClose: () => void;
  /** The project's name, for the questions. */
  readonly name: () => Promise<string>;
}

const failed = (error: unknown): { error: string } => ({ error: messageOf(error) });

export function portOf(link: Link): LayoutPort {
  return {
    read: (projectId) => link.request('get-overview-layout', projectId).catch(failed),
    save: (projectId, layout, revision) => link.request('save-overview-layout', projectId, layout, revision).catch(failed),
    reset: (projectId) => link.request('reset-overview-layout', projectId).catch(failed),
  };
}

export async function save({ link, dialogs }: Shell, saving: Saving): Promise<void> {
  const { projectId, edit, set, onClose } = saving;
  const result = await saveEdit(portOf(link), projectId, edit);
  if (result.state === 'saved') {
    onClose();
    return;
  }
  if (result.state === 'failed') {
    dialogs.notice(result.message, 'error');
    return;
  }
  const choice = await dialogs.pick({
    title: `${CHANGED_ELSEWHERE} ${CHANGED_HINT}`,
    choices: [
      { id: 'load', title: 'Show the new one' },
      { id: 'mine', title: 'Keep mine, to save it over the new one' },
    ],
  });
  if (choice === 'load') set(loadFound(edit, result.found, { text: 'The new overview', id: null }));
  if (choice === 'mine') set(rebased(edit, result.found));
}

/** The project goes back to the common Overview: its own is removed, which cannot be undone. */
export async function follow({ link, dialogs }: Shell, { projectId, edit, onClose, name }: Saving): Promise<void> {
  const project = await name();
  if (!(await dialogs.confirm({ title: 'Use the common Overview', text: followText(project), yes: 'Remove its own', danger: true }))) return;
  const result = await followCommon(portOf(link), projectId, edit.base);
  if (result.state === 'saved') onClose();
  else dialogs.notice(result.message, 'error');
}

export async function leave({ dialogs }: Shell, { edit, onClose, name }: Saving): Promise<void> {
  if (isChanged(edit)) {
    const text = `Lose the changes you made to ${editName(edit.scope, await name())}?`;
    if (!(await dialogs.confirm({ title: 'Discard changes', text, yes: 'Discard', danger: true }))) return;
  }
  onClose();
}
