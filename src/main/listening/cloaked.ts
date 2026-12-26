// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Whether Windows keeps a window of the app on a virtual desktop that is not
// the one on the screen: it calls such a window visible, and cloaks it.
import type * as Koffi from 'koffi';
import { messageOf } from '../../common/unknown-values';

type Cloaked = (window: bigint, what: number, cloaked: number[], size: number) => number;

const CLOAKED = 14;
const NUMBER_BYTES = 4;

function cloakedOf(koffi: Pick<typeof Koffi, 'load' | 'out' | 'pointer'>): Cloaked {
  const answer = koffi.out(koffi.pointer('uint32'));
  return koffi.load('dwmapi.dll').func('__stdcall', 'DwmGetWindowAttribute', 'int32', ['intptr', 'uint32', answer, 'uint32']);
}

/** `load` gives koffi, at the first question. A window it cannot tell of counts as seen. */
export function cloakReader(load: () => Parameters<typeof cloakedOf>[0], log: { error(...args: unknown[]): void }): (handle: Buffer) => boolean {
  let ask: Cloaked | null = null;
  const open = (): Cloaked => {
    try {
      return cloakedOf(load());
    } catch (err) {
      log.error('[listening] Windows cannot be asked which desktop a window is on:', messageOf(err));
      return () => 0;
    }
  };
  return (handle) => {
    ask ??= open();
    const cloaked = [0];
    return ask(handle.readBigInt64LE(), CLOAKED, cloaked, NUMBER_BYTES) === 0 && cloaked[0] !== 0;
  };
}
