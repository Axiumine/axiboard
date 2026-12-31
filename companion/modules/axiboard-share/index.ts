// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { requireOptionalNativeModule } from 'expo';

// What other apps share with Axiboard (Android's share sheet): a text, a link or one image, with its caption if any. The native side takes
// content:// images alone, copies one into the app's cache up to a size, and reads a text up to a length. Without the
// module (iOS, a computer, Expo Go, an app built before it) nothing comes.

export type NativeShare = { kind: 'text'; text: string } | { kind: 'image'; uri: string; mimeType: string; width: number; height: number; size: number; text?: string };

type Native = {
  take(maxBytes: number, maxChars: number): Promise<NativeShare | null>;
  addListener(event: 'onShare', listener: () => void): { remove(): void };
};

const native = requireOptionalNativeModule<Native>('AxiboardShare');

/** Whether this build can be shared to. */
export const sharingAvailable = !!native;

/** What was shared and not yet taken, once; rejects with what is wrong with it. */
export async function takeShare(maxBytes: number, maxChars: number): Promise<NativeShare | null> {
  return native ? native.take(maxBytes, maxChars) : null;
}

/** Calls `onShare` when something is shared while the app runs; gives back what stops it. */
export function watchShares(onShare: () => void): () => void {
  if (!native) return () => {};
  const listening = native.addListener('onShare', onShare);
  return () => listening.remove();
}
