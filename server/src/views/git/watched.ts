// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A read of a repository that stays with it: done again when the computer says it changed, and looked at on a slow beat
// while it is on screen.
import type { Link } from '../../link/link';
import { useLoaded, type Loaded } from '../../ui/hooks';
import { useFolderChanges } from './repos';
import { useSlowLook } from './slow-look';

export function useWatched<T>(key: string, folder: string, read: (link: Link) => Promise<T>): Loaded<T> {
  const loaded = useLoaded(key, read);
  useFolderChanges([folder], loaded.reload);
  useSlowLook(loaded, read);
  return loaded;
}
