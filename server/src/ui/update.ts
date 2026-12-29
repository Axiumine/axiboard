// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A newer version is out: what the engine's watch (engine/updates.ts) told, and how to install it. Nothing installs
// itself: the command is shown, and copied.
import type { UpdateNotice } from '../engine/updates';
import { useCopy } from './clipboard';
import { useShell } from './hooks';

export interface Update {
  readonly version: string;
  /** Asks with the command on screen, and copies it on yes. */
  readonly show: () => void;
}

/** Null while there is no newer version. */
export function useUpdate(notice: UpdateNotice | null): Update | null {
  const { dialogs } = useShell();
  const copy = useCopy();
  if (!notice) return null;
  const { version, command, page } = notice;
  const ask = async (): Promise<void> => {
    const yes = await dialogs.confirm({ title: `Axiboard Server ${version} is out`, text: `To install it, run on this server:\n\n${command}\n\n${page}`, yes: 'Copy the command' });
    if (yes) copy(command);
  };
  return { version, show: () => void ask() };
}
