// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A file on screen hears that it was written to, as the desktop's viewer does: the computer watches it, once for all who
// have it open. A tree has its folders watched the same way.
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

/** As many folders as a tree has watched at once: the ones opened first, the root among them. */
const MOST_FOLDERS = 200;

/** The folders a tree shows: what is made, renamed or deleted in one of them, by whatever, reads the tree again. */
export function useWatchedFolders(folders: readonly string[], changed: () => void): void {
  const { link } = useShell();
  const key = folders.slice(0, MOST_FOLDERS).join('\n');
  useEffect(() => {
    const paths = key.split('\n');
    for (const path of paths) link.computer('watch-file', path).catch(unwatched);
    return () => {
      for (const path of paths) link.computer('unwatch-file', path).catch(unwatched);
    };
  }, [link, key]);
  useEngineEvent(({ event, args }) => {
    if (event === 'file-changed' && key.split('\n').includes(String(args[0]))) changed();
  });
}
