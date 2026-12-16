// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Types the renderer's TypeScript shares: the bridge islands put on window and
// window.api, typed by the IPC contract (src/common/ipc/types.d.ts).
import type { WindowApi } from '../common/ipc/types';
import type { SbBridge } from './state/bridge';

declare global {
  interface Window {
    __ax?: SbBridge;
    api: WindowApi;
  }
}

export {};
