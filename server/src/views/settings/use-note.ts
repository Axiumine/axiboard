// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The note under a setting once something was done with it: saved, or why not.
import type { SaveNote } from '@axiboard/shared/settings-fields';
import { useCallback, useState } from 'react';
import { messageOf } from '../../ui/hooks';

export interface RowNote {
  readonly id: string;
  readonly note: SaveNote;
}

export interface Notes {
  readonly note: RowNote | null;
  /** Waits for a change of the row `id`, shows its note and then reads again with `after`. */
  readonly report: (id: string, change: Promise<SaveNote | null>, after: () => void) => void;
}

export function useNote(): Notes {
  const [note, setNote] = useState<RowNote | null>(null);
  const report = useCallback<Notes['report']>((id, change, after) => {
    change
      .then((found) => {
        if (found) setNote({ id, note: found });
        after();
      })
      .catch((error: unknown) => setNote({ id, note: { error: messageOf(error) } }));
  }, []);
  return { note, report };
}
