// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The order of what is pinned in the sidebar's Files tab, for a paired device: a pinned file put in another place, a
// project's group pinned to the top, and its place there. None of them adds a file to the lists: a device can read only
// the files they hold (remote-listed-files.ts).

import { allow } from './remote-api';
import { isBool, isInt, isPath, isString } from './remote-checks';

/** A place among the pinned ones. */
const isPlace = isInt(0, 10_000);
/** A project's group, by the name of its folder in Claude Code's. */
const isGroup = isString(4096);

allow('move-pinned-file', [isPath, isPlace], { local: true });
allow('set-files-project-pinned', [isGroup, isBool], { local: true });
allow('move-pinned-files-project', [isGroup, isPlace], { local: true });

export type PinChannel = 'move-pinned-file' | 'set-files-project-pinned' | 'move-pinned-files-project';

/** The local methods for createRemoteApi: each makes its change after the ones asked before it (`inTurn`). */
export function createPinnedFiles({ inTurn, change }: { inTurn: (apply: () => unknown) => unknown; change: (channel: PinChannel, ...args: unknown[]) => unknown }) {
  const method =
    (channel: PinChannel) =>
    (_client: unknown, ...args: unknown[]) =>
      inTurn(() => change(channel, ...args));
  return {
    'move-pinned-file': method('move-pinned-file'),
    'set-files-project-pinned': method('set-files-project-pinned'),
    'move-pinned-files-project': method('move-pinned-files-project'),
  };
}
