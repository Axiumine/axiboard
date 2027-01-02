// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { router, type Href } from 'expo-router';
// Not in its index: how Expo Router writes a link given as an object. Look here after an SDK upgrade.
import { resolveHref } from 'expo-router/build/link/href';
import { Alert, AppRegistry } from 'react-native';

import { takeAllHandoffs } from '@/agents/handoff';
import { appliedLook } from '@/app-theme/active';
import { useReloadHolds } from '@/app-theme/holds';
import { readSaved } from '@/app-theme/saved';
import { transferRunning } from '@/files/download';
import { leaveFiles } from '@/files/drafts/open-files';
import { settleNote } from '@/notes/panel';
import { leaveOverviews } from '@/overview/edit/leave';
import { needShell } from '@/shell/shell';
import { onTold } from '@/shell/windows.web';
import { useConnection } from '@/store/connection';

// A window of its own on a computer (desktop/src/main.ts): the app's page again,
// with WindowRoot in place of the screens, and a connection of its own. It has
// no screens to go to: what it opens (a session, a file) opens in the main
// window, as on Android and as the desktop's own windows do.

/** Whether something here has edits not saved, once what was just saved has said so (the editor's page answers a little later). */
async function hasUnsaved(): Promise<boolean> {
  for (let tries = 0; tries < 8; tries++) {
    if (useReloadHolds.getState().count === 0) return false;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return true;
}

/** Whether what is open here may go, after saving what saves by itself. */
async function mayClose(): Promise<boolean> {
  if (!(await settleNote()) || !(await leaveOverviews()) || !(await leaveFiles())) return false;
  const unsaved = await hasUnsaved();
  if (!unsaved && !transferRunning()) return true;
  return new Promise((resolve) => {
    Alert.alert(
      'Close this window?',
      unsaved ? 'It has edits that were not saved. They are lost when it closes.' : 'A file is on its way. It stops when the window closes.',
      [
        { text: 'Stay', style: 'cancel', onPress: () => resolve(false) },
        { text: 'Close', style: 'destructive', onPress: () => resolve(true) },
      ],
      { cancelable: false },
    );
  });
}

/** The main window took new colours: this one too, when it loses nothing by starting again. */
async function takeLook() {
  if (readSaved().theme === appliedLook.theme || useReloadHolds.getState().count > 0 || transferRunning()) return;
  if (await settleNote()) window.location.reload();
}

export function runOwnWindow(spec: string): void {
  const { windows, onCommand } = needShell();
  // The texts waiting for a screen are of this page: they go with the address.
  const inMain = (href: Href) => {
    const texts = takeAllHandoffs();
    windows.openInMain(resolveHref(href), Object.keys(texts).length ? JSON.stringify(texts) : undefined);
  };
  Object.assign(router, {
    push: inMain,
    navigate: inMain,
    replace: inMain,
    dismissTo: inMain,
    back() {},
    dismiss() {},
    dismissAll() {},
    setParams() {},
    canGoBack: () => false,
    canDismiss: () => false,
  });
  onCommand((command) => {
    if (command.type === 'close') mayClose().then(windows.answerClose, () => windows.answerClose(true));
    else if (command.type === 'resumed') useConnection.getState().checkConnection();
  });
  onTold((what) => {
    if (what === 'look') void takeLook();
    else void useConnection.getState().init();
  });
  void useConnection.getState().init();
  // React Native's types know only a phone's root.
  const rootTag = document.getElementById('root') as never;
  AppRegistry.runApplication('window', { rootTag, initialProps: { window: spec } });
}
