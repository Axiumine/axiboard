// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the pages that show a document share (pdf.ts, pptx.ts). The app hands the file over in pieces, as base64,
// through injectJavaScript (window.ax.add, then window.ax.open), and the page answers with postMessage:
//   ready                   the page can take the file
//   shown { pages }         the document is on screen
//   failed { message }      it cannot be shown
// Before the file is read the page shuts itself: no request leaves it, no script of the document runs, and a
// link in it opens nothing.

type PageWindow = Window & { ReactNativeWebView?: { postMessage: (data: string) => void }; ax?: unknown };

export const post = (message: Record<string, unknown>): void => (window as PageWindow).ReactNativeWebView?.postMessage(JSON.stringify(message));

/** `eval` stays for the app's own calls on a computer; no inline script or handler runs from here on. */
const POLICY = "default-src 'none'; script-src 'unsafe-eval'; style-src 'unsafe-inline'; img-src data: blob:; font-src data: blob:; media-src data: blob:; connect-src 'none'; base-uri 'none'; form-action 'none'";

function lockDown(): void {
  const policy = document.createElement('meta');
  policy.httpEquiv = 'Content-Security-Policy';
  policy.content = POLICY;
  document.head.appendChild(policy);
  for (const event of ['click', 'auxclick']) {
    document.addEventListener(
      event,
      (e) => {
        if ((e.target as Element | null)?.closest?.('a, area')) e.preventDefault();
      },
      true,
    );
  }
}

function bytesOf(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** `show` gets the file and answers with how many pages it put on screen; it throws why it cannot. */
export function documentPage(show: (bytes: Uint8Array) => Promise<number>, failure: (error: unknown) => string): void {
  lockDown();
  const pieces: string[] = [];
  const status = document.getElementById('status')!;
  (window as PageWindow).ax = {
    add: (piece: string) => pieces.push(piece),
    open: () => {
      show(bytesOf(pieces.join(''))).then(
        (pages) => {
          status.hidden = true;
          post({ type: 'shown', pages });
        },
        (error: unknown) => {
          const message = failure(error);
          status.textContent = message;
          post({ type: 'failed', message });
        },
      );
      pieces.length = 0;
    },
  };
  post({ type: 'ready' });
}
