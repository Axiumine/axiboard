// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { router, usePreventRemove } from 'expo-router';
import { useEffect } from 'react';

import { useScreenShown } from '@/layout/shown';
import { keepTouch } from '@/layout/touched';
import { afterOverview, leaveEdit } from './leave';
import { useIsUnsaved, useOpenEdit } from './open-edits';

type Go = typeof router.push;

/** What opens another screen asks first. Returns what gives the router back. */
function holdRouter(projectId: string): () => void {
  const { push, navigate, replace, dismissTo } = router;
  const held =
    (go: Go): Go =>
    (...where) =>
      afterOverview(projectId, () => go(...where));
  const asking = { push: held(push), navigate: held(navigate), replace: held(replace), dismissTo: held(dismissTo) };
  Object.assign(router, asking);
  // Expo Router writes its own in it again when the app opens after Back: those stay.
  return () => {
    if (router.push === asking.push) Object.assign(router, { push, navigate, replace, dismissTo });
  };
}

/**
 * On the page of a project, whose Overview may be composed: going back, or anywhere else, asks before something unsaved is
 * left. `isOverview` says whether the Overview is the tab it shows. A window of its own has no screens to leave: it asks for
 * its tabs and as it closes.
 */
export function useEditHold(projectId: string, isOverview: boolean): void {
  const open = useOpenEdit(projectId);
  const isUnsaved = useIsUnsaved(open);
  const isShown = useScreenShown();
  usePreventRemove(isUnsaved, ({ repeat }) => {
    if (!open) return;
    const touchAgain = keepTouch();
    void leaveEdit(open).then((isLeft) => {
      if (!isLeft) return;
      touchAgain();
      repeat();
    });
  });
  const isHeld = isUnsaved && isOverview && isShown;
  useEffect(() => (isHeld ? holdRouter(projectId) : undefined), [isHeld, projectId]);
}
