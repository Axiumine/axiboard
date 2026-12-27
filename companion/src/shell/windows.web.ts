// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { Told } from './windows';
import { shell } from './shell';

// Every window is a page of the same address: what one says here, the others hear.
const channel = new BroadcastChannel('axiboard-windows');

export function tellWindows(what: Told): void {
  channel.postMessage(what);
}

export function onTold(listener: (what: Told) => void): () => void {
  const hear = (event: MessageEvent<Told>) => listener(event.data);
  channel.addEventListener('message', hear);
  return () => channel.removeEventListener('message', hear);
}

export const closeOwnWindows = async (): Promise<boolean> => (shell ? shell.windows.closeAll() : true);
