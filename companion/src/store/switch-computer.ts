// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { router } from 'expo-router';
import { Alert } from 'react-native';

import { useReloadHolds } from '@/app-theme/holds';
import { cancelDictation } from '@/dictation/dictation';
import { transferRunning } from '@/files/download';
import { leaveFiles } from '@/files/drafts/open-files';
import { closeNote } from '@/notes/panel';
import { leaveOverviews } from '@/overview/edit/leave';
import { useDrafts } from '@/sessions/drafts';
import { closeOwnWindows } from '@/shell/windows';
import { useConnection } from '@/store/connection';

// Leaving the computer in use for another one, from the screens: what is open
// belongs to the computer left behind, so nothing of it may be lost, or end up
// on the other one.

/** Asks whether unsaved edits may go; true to go on. */
function askToLose(): Promise<boolean> {
  return new Promise((resolve) => {
    Alert.alert(
      'Leave this computer?',
      'A file open here has edits that were not saved. They are lost when another computer is used.',
      [
        { text: 'Stay', style: 'cancel', onPress: () => resolve(false) },
        { text: 'Leave', style: 'destructive', onPress: () => resolve(true) },
      ],
      { cancelable: false },
    );
  });
}

/**
 * Whether the computer in use can be left now: not while a file is on its way
 * (the pieces left would go to the other computer), the open note and the
 * Overview being composed saved, and unsaved edits given up only by the user.
 * On a computer the windows beside the main one close, each after the same.
 */
export async function canLeaveComputer(): Promise<boolean> {
  const attaching = Object.values(useDrafts.getState().bySession).some((draft) => draft.attachments.some((item) => item.state === 'uploading'));
  if (transferRunning() || attaching) {
    Alert.alert('A file is on its way', 'Wait for the download or upload to end, or cancel it, then change computer.');
    return false;
  }
  if (!(await closeNote()) || !(await leaveOverviews()) || !(await leaveFiles())) return false;
  if (useReloadHolds.getState().count > 0 && !(await askToLose())) return false;
  // A computer's windows of their own show the computer left behind.
  if (!(await closeOwnWindows())) return false;
  // What is being said is for a session of this one.
  cancelDictation();
  return true;
}

/** Back to the first screen: the ones over it show the computer left behind. */
export function leaveScreens() {
  if (router.canDismiss()) router.dismissAll();
}

/** Use another paired computer. False when the user stays, or something must end first. */
export async function switchComputer(deviceId: string): Promise<boolean> {
  if (useConnection.getState().desktop?.deviceId === deviceId) return true;
  if (!(await canLeaveComputer())) return false;
  leaveScreens();
  await useConnection.getState().switchTo(deviceId);
  return true;
}

/** Forget a computer: the one in use is left for the next one first. False when the user stays. */
export async function forgetComputer(deviceId: string): Promise<boolean> {
  const { desktop, forget } = useConnection.getState();
  if (desktop?.deviceId === deviceId) {
    if (!(await canLeaveComputer())) return false;
    leaveScreens();
  }
  await forget(deviceId);
  if (!useConnection.getState().desktop) router.replace('/pair');
  return true;
}
