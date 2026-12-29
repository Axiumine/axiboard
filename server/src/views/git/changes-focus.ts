// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What another view asked the Changes view to show first: a file, or the commit of what is staged.
import { isStaged } from '@axiboard/shared/git-staging';
import { useEffect, useRef } from 'react';
import type { ViewTarget } from '../../ui/contract';
import type { ChangeRow } from './changes-rows';
import type { ChangesStore } from './changes-state';

/** Once, when the rows are read. */
export function useFocusOn(focusOn: ViewTarget['focusOn'], rows: readonly ChangeRow[], state: ChangesStore): void {
  const done = useRef(false);
  useEffect(() => {
    if (done.current || !rows.length) return;
    done.current = true;
    const file = rows.find((row) => row.kind === 'file' && row.change.path === focusOn?.['file']);
    const staged = focusOn?.['commit'] ? rows.find((row) => row.repo.changes?.some(isStaged)) : undefined;
    if (file) state.set({ selected: file.key });
    if (staged) state.set({ selected: staged.repo.path, side: 'right', panel: { kind: 'commit', folder: staged.repo.path } });
  });
}
