// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { Alert } from 'react-native';

import { keepTouch } from '@/layout/touched';
import { CHANGED_ELSEWHERE, CHANGED_HINT, editName } from '@axiboard/shared/overview/edit-words';
import { closeEdit, closeUnchanged, saveAndClose, unsavedEdits, type OpenEdit } from './open-edits';

// Before an Overview that was composed and not saved is left, for another tab, another screen, another computer or because
// its window closes, the user says whether to save it: the question the desktop asks.

/** The edits on screen. The same one can be there twice, in the project's page and in a window of its own. */
const inSight: OpenEdit[] = [];

/** The edit is on screen until the function it returns is called. */
export function setInSight(open: OpenEdit): () => void {
  inSight.push(open);
  return () => {
    inSight.splice(inSight.indexOf(open), 1);
  };
}

/** The edit of the project on screen. */
const editInSight = (projectId: string): OpenEdit | undefined => inSight.find(({ project }) => project.id === projectId);

type Choice = 'save' | 'discard' | 'stay';

function askToSave(name: string): Promise<Choice> {
  return new Promise((resolve) => {
    Alert.alert(
      `Do you want to save the changes you made to ${name}?`,
      "Your changes will be lost if you don't save them.",
      [
        { text: "Don't save", style: 'destructive', onPress: () => resolve('discard') },
        { text: 'Cancel', style: 'cancel', onPress: () => resolve('stay') },
        { text: 'Save', onPress: () => resolve('save') },
      ],
      { cancelable: true, onDismiss: () => resolve('stay') },
    );
  });
}

/** It could not be saved: the edit says why, where the user can see it. */
function tellNotSaved({ store, project }: OpenEdit): void {
  if (editInSight(project.id)?.store === store) return;
  const { edit, error, found } = store.state();
  const name = editName(edit.scope, project.name);
  Alert.alert(`${name.charAt(0).toUpperCase()}${name.slice(1)} is not saved`, error ?? (found ? CHANGED_ELSEWHERE : ''));
}

async function ask(open: OpenEdit): Promise<boolean> {
  const { store, project } = open;
  if (!store.isUnsaved) return true;
  const { edit, isSaving } = store.state();
  if (!isSaving) {
    const choice = await askToSave(editName(edit.scope, project.name));
    if (choice === 'discard') closeEdit(open);
    if (choice !== 'save') return choice === 'discard';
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
  const answer = ask(open).finally(() => {
    asked.delete(open);
  });
  asked.set(open, answer);
  return answer;
}

/** Whether every edit can be left, with the screens they are on. */
export async function leaveOverviews(): Promise<boolean> {
  for (const open of unsavedEdits()) if (!(await leaveEdit(open))) return false;
  return true;
}

/** Ends the edit with everything as it was, after asking when something changed. */
export function cancelEdit(open: OpenEdit): void {
  void leaveEdit(open).then((isLeft) => {
    if (isLeft) closeEdit(open);
  });
}

const askedOf = new WeakSet<object>();

/** Another layout was saved while this one was composed: which of the two stays. Asked once for each that is found. */
export function askWhichStays(open: OpenEdit): void {
  const { store } = open;
  const { found } = store.state();
  if (!found || askedOf.has(found)) return;
  askedOf.add(found);
  const goBack = () => store.closeFound();
  Alert.alert(
    CHANGED_ELSEWHERE,
    CHANGED_HINT,
    [
      { text: 'Cancel', style: 'cancel', onPress: goBack },
      { text: 'Load the new one', onPress: () => store.loadFound() },
      {
        text: 'Keep mine',
        onPress: () => {
          void saveAndClose(open, () => store.keepMine());
        },
      },
    ],
    { cancelable: true, onDismiss: goBack },
  );
}

/** Goes elsewhere from the project once its Overview on screen can be left: at once when it has nothing unsaved. */
export function afterOverview(projectId: string, go: () => void): void {
  const open = editInSight(projectId);
  if (!open?.store.isUnsaved) {
    if (open) closeUnchanged(open);
    go();
    return;
  }
  const touchAgain = keepTouch();
  void leaveEdit(open).then((isLeft) => {
    if (!isLeft) return;
    touchAgain();
    // Once the screen is drawn without the edit, which held it.
    setTimeout(go, 0);
  });
}
