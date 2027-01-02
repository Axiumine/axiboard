// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useCallback, useState } from 'react';

import { ConnectionError, TimeoutError } from '@/remote/client';

/**
 * What a terminal says went wrong. A call that got no answer is over once the terminal is seen to be live: its answer
 * comes late (`failed` listens for it), or output arrives (`heard`). What the computer refused stays until a call goes
 * through (`answered`).
 */
export function useTrouble() {
  const [trouble, setTrouble] = useState<Error | null>(null);
  const answered = useCallback(() => setTrouble(null), []);
  const heard = useCallback(() => setTrouble((now) => (now instanceof ConnectionError ? null : now)), []);
  const failed = useCallback(
    (error: Error) => {
      setTrouble(error);
      if (error instanceof TimeoutError) void error.late?.then(answered, () => {});
    },
    [answered],
  );
  return { error: trouble?.message ?? '', answered, heard, failed };
}
