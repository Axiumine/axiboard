// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { router } from 'expo-router';
import { Alert } from 'react-native';

import { useReloadHolds } from '@/app-theme/holds';
import { leaveFiles } from '@/files/drafts/open-files';
import { leaveOverviews } from '@/overview/edit/leave';

/** Whether what is open over the workspace may close for a tab of it. */
async function mayLeaveScreens(): Promise<boolean> {
  if (!(await leaveOverviews()) || !(await leaveFiles())) return false;
  if (useReloadHolds.getState().count === 0) return true;
  return new Promise((resolve) => {
    Alert.alert(
      'Leave this screen?',
      'It has edits that were not saved. They are lost when it closes.',
      [
        { text: 'Stay', style: 'cancel', onPress: () => resolve(false) },
        { text: 'Leave', style: 'destructive', onPress: () => resolve(true) },
      ],
      { cancelable: false },
    );
  });
}

/** Closes what is open over the workspace, for a page that takes its place; false when the user stays there. */
export async function leaveScreens(): Promise<boolean> {
  if (!router.canDismiss()) return true;
  if (!(await mayLeaveScreens())) return false;
  router.dismissAll();
  return true;
}
