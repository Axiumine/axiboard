// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The keyboard shortcuts of the computer (shortcuts-store.ts), for a paired device: read, changed and put back as in
// Settings › Shortcuts, with the same refusals. A device is told whether the computer is a Mac, where the keys differ.
import type { DeviceShortcutChange, DeviceShortcuts } from '../../shared/src/remote/dto-computer';
import { allow, allowEvent } from './remote-api';
import { fields, isBool, isString, optional } from './remote-checks';
import type { Shortcuts } from './shortcuts-store-types';

/** Longer than any combination: what is one is the store's to say. */
const MOST_CHARS = 64;

// They changed, at the computer or from a device: read them again.
allowEvent('computer-shortcuts-changed');

export function offerShortcuts({ shortcuts, isMac }: { shortcuts: Pick<Shortcuts, 'changes' | 'set' | 'reset'>; isMac: boolean }): void {
  allow('get-computer-shortcuts', [], { local: true, run: (): DeviceShortcuts => ({ isMac, changes: shortcuts.changes() }) });
  allow('set-computer-shortcut', [isString(MOST_CHARS), fields({ keys: optional(isString(MOST_CHARS)), isFirst: optional(isBool), take: optional(isBool) })], {
    local: true,
    run: (_client: unknown, id: string, { keys, isFirst, take }: DeviceShortcutChange) => shortcuts.set(id, isFirst === true ? undefined : (keys ?? null), take === true),
  });
  allow('reset-computer-shortcuts', [], { local: true, run: () => shortcuts.reset() });
}
