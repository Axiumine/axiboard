// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The editors of an agent's page that hold something not saved, which goes with them: whatever is about to close one
// asks here first.
import { useEffect } from 'react';
import { confirmOnTarget } from '../../ui/overlay-target';

const unsaved = new Set<object>();

/** An editor says, while it is on screen, whether it holds something not saved. */
export function useUnsaved(isDirty: boolean): void {
  useEffect(() => {
    if (!isDirty) return undefined;
    const editor = {};
    unsaved.add(editor);
    return () => {
      unsaved.delete(editor);
    };
  }, [isDirty]);
}

/** Whether the editors can be closed: at once with nothing unsaved, else once the user gave it up. */
export function leaveEditors(): boolean {
  return !unsaved.size || confirmOnTarget('Discard what you wrote and did not save?');
}
