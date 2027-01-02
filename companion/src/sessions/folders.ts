// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { Alert } from 'react-native';

import { act } from '@/projects/queries';
import { refreshSessionLists } from './refresh';

// The folders of the lists of sessions: one added, which brings back a hidden one, and one hidden.

/** Adds a folder to the lists; false when the computer could not, which is told. */
export async function addFolder(folder: string): Promise<boolean> {
  try {
    await act('add-project', [folder]);
  } catch (err: any) {
    Alert.alert('Could not add the folder', err.message);
    return false;
  }
  void refreshSessionLists();
  return true;
}

async function hide(folder: string, after?: () => void): Promise<void> {
  try {
    await act('remove-project', [folder]);
  } catch (err: any) {
    Alert.alert('Could not hide the folder', err.message);
    return;
  }
  void refreshSessionLists();
  after?.();
}

/** Asks, then hides a folder from the lists. `after` runs once it is hidden. */
export function askToHide({ folder, title, text, after }: { folder: string; title: string; text: string; after?: () => void }): void {
  Alert.alert(title, text, [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Hide', style: 'destructive', onPress: () => void hide(folder, after) },
  ]);
}
