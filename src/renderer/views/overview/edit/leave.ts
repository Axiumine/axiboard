// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Before an Overview that was composed and not saved is left, for another tab, another project or because the window closes,
// the user says whether to save it: the question every file with unsaved text asks.
import { CHANGED_ELSEWHERE, editName } from '../../../../../shared/src/overview/edit-words';
import { textIn } from '../../../../common/unknown-values';
import { optionalApi } from '../../../state/optional-api';
import { alertOnTarget } from '../../../ui/overlay-target';
import { closeEdit, saveAndClose, unsavedEdits, type OpenEdit } from './open-edits';

/** The edit in the page, with its element. */
let inPage: { open: OpenEdit; editor: HTMLElement } | null = null;

/** The page has this edit until the function it returns is called. */
export function setEditInPage(open: OpenEdit, editor: HTMLElement): () => void {
  const mine = { open, editor };
  inPage = mine;
  return () => {
    if (inPage === mine) inPage = null;
  };
}

/** An edit in the page is not always in sight: a session or the settings may be over it. */
const editInSight = (): OpenEdit | null => (inPage && inPage.editor.getClientRects().length > 0 ? inPage.open : null);

/** It could not be saved, for an error or for another layout in its place: the edit says why, where the user can see it. */
function tellNotSaved(open: OpenEdit): void {
  if (editInSight() === open) return;
  const { edit, error } = open.store.state();
  const name = editName(edit.scope, open.project.name);
  alertOnTarget(`${name.charAt(0).toUpperCase()}${name.slice(1)} is not saved.\n${error ?? CHANGED_ELSEWHERE}`);
}

async function ask(open: OpenEdit): Promise<boolean> {
  const { store, project } = open;
  if (!store.isUnsaved) return true;
  const { edit, isSaving } = store.state();
  if (!isSaving) {
    const choice = await window.api.confirmUnsavedChanges(editName(edit.scope, project.name));
    if (choice === 'discard') {
      closeEdit(open);
      return true;
    }
    if (choice !== 'save') return false;
  }
  if (await saveAndClose(open)) return true;
  tellNotSaved(open);
  return false;
}

const asked = new Map<OpenEdit, Promise<boolean>>();

/** Whether the edit can be left: at once when nothing is lost, else once the user said so. Asked again meanwhile, it is the same question. */
export function leaveEdit(open: OpenEdit): Promise<boolean> {
  const before = asked.get(open);
  if (before) return before;
  const answer = ask(open)
    .catch((error: unknown) => {
      alertOnTarget(textIn(error));
      return false;
    })
    .finally(() => {
      asked.delete(open);
    });
  asked.set(open, answer);
  return answer;
}

/** Whether the Overview in sight has something that leaving it would lose. */
export const isOverviewUnsaved = (): boolean => editInSight()?.store.isUnsaved === true;

/** Whether the Overview in sight can be left. */
export async function leaveOverview(): Promise<boolean> {
  const open = editInSight();
  return open === null || leaveEdit(open);
}

/** Goes elsewhere, once the Overview in sight can be left: at once when it has nothing unsaved, or when `to` is where it is. */
export function afterOverview(go: () => void, to?: { projectId: string; tab: string | undefined }): void {
  const stays = to !== undefined && editInSight()?.project.id === to.projectId && (to.tab ?? 'overview') === 'overview';
  if (stays || !isOverviewUnsaved()) go();
  else
    void leaveOverview().then((left) => {
      if (left) go();
    });
}

async function leaveAll(): Promise<boolean> {
  for (const open of unsavedEdits()) if (!(await leaveEdit(open))) return false;
  return true;
}

/** Answers the main process when the window is closing (src/main/app/unsaved-overviews.ts). */
export function installOverviewLeaving(): void {
  const api = optionalApi();
  api?.onOverviewCloseAsked?.(() => {
    // At once, before the user is asked: a page that does not say it got the question is not waited for.
    api.answerOverviewClose?.('asking');
    void leaveAll().then((goes) => {
      api.answerOverviewClose?.(goes);
    });
  });
}
