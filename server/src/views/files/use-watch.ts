// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A file on screen hears that it was written to, as the desktop's viewer does: the computer watches it, once for all who
// have it open.
import { resolve } from 'node:path';
import { useEffect } from 'react';
import { useEngineEvent, useShell } from '../../ui/hooks';

// One that cannot be watched, as one that is not there yet, is read when it is opened or reloaded.
const unwatched = (): undefined => undefined;

export function useWatched(filePath: string, written: () => void): void {
  const { link } = useShell();
  useEffect(() => {
    link.computer('watch-file', filePath).catch(unwatched);
    return () => {
      link.computer('unwatch-file', filePath).catch(unwatched);
    };
  }, [link, filePath]);
  const path = resolve(filePath);
  useEngineEvent(({ event, args }) => {
    if (event === 'file-changed' && args[0] === path) written();
  });
}
