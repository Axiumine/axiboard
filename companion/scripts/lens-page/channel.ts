// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The way out of the page of the Lens: it has no network, so each request goes to the app as a message, and the app asks the
// computer through the encrypted channel (src/main/remote-lens.ts). An answer comes back in pieces of gzip, as base64.

import { ORIGIN } from './linking';

type PageWindow = Window & { ReactNativeWebView?: { postMessage: (data: string) => void } };

export const post = (message: Record<string, unknown>): void => (window as PageWindow).ReactNativeWebView?.postMessage(JSON.stringify(message));

interface Asked {
  pieces: Uint8Array<ArrayBuffer>[];
  answered: (answer: Response) => void;
  failed: (error: Error) => void;
}

const asked = new Map<number, Asked>();
let last = 0;

function bytesOf(base64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** The statuses whose answer has no body, which Response refuses with one. */
const EMPTY = new Set([101, 204, 205, 304]);

/** What the app calls with the answers, through injectJavaScript. */
export const answers = {
  piece(id: number, base64: string): void {
    asked.get(id)?.pieces.push(bytesOf(base64));
  },
  done(id: number, status: number, type: string): void {
    const one = asked.get(id);
    asked.delete(id);
    if (!one) return;
    const body = EMPTY.has(status) ? null : new Blob(one.pieces).stream().pipeThrough(new DecompressionStream('gzip'));
    one.answered(new Response(body, { status, headers: { 'Content-Type': type } }));
  },
  fail(id: number, message: string): void {
    asked.get(id)?.failed(new TypeError(message));
    asked.delete(id);
  },
};

export function ask(path: string, method = 'GET', body?: string, signal?: AbortSignal | null): Promise<Response> {
  return new Promise((answered, failed) => {
    signal?.throwIfAborted();
    const id = ++last;
    asked.set(id, { pieces: [], answered, failed });
    signal?.addEventListener('abort', () => {
      asked.delete(id);
      failed(signal.reason instanceof Error ? signal.reason : new DOMException('Aborted', 'AbortError'));
    });
    post({ type: 'ask', id, method, path, ...(body !== undefined && { body }) });
  });
}

/** The path of an address of the Lens, or null for one that leads elsewhere. */
export function pathOf(address: string): string | null {
  if (/^(?:blob|data):/.test(address)) return null;
  const url = new URL(address, ORIGIN);
  const isHere = url.origin === ORIGIN || url.origin === window.location.origin;
  return isHere ? url.pathname + url.search : null;
}
