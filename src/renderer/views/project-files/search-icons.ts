// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Search view's own icons (search.tsx).

// Preserve Case, as the editor's find bar draws it (editor/find.mjs).
export const PRESERVE_CASE_ICON =
  '<svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M5.6 11.5h-1.2l-.7-2H1.2l-.7 2H-.6L2 3.8h1.1zM3.4 8.4 2.5 5.6l-1 2.8zM7 3.8h2.7c1.6 0 2.4.7 2.4 1.9 0 .8-.4 1.3-1.1 1.6.9.2 1.4.9 1.4 1.8 0 1.5-1 2.4-2.7 2.4H7zm1.1 3.2h1.4c.9 0 1.4-.4 1.4-1.1s-.5-1.1-1.4-1.1H8.1zm0 3.5h1.6c1 0 1.6-.5 1.6-1.3s-.6-1.2-1.6-1.2H8.1z"/><path d="M13 13h3v1h-3z"/></svg>';

export const SICONS = {
  caseSensitive: (s = 14) =>
    `<svg width="${s}" height="${s}" viewBox="0 0 16 16" fill="currentColor"><path d="M7.5 12.5h-1.2l-.9-2.6H2.3l-.9 2.6H.2L3.2 4h1.3zm-2.5-3.6L3.9 5.6 2.7 8.9zM14.5 12.5h-1.1v-.8c-.5.6-1 1-1.9 1-1.1 0-1.9-.7-1.9-1.8 0-1.1.8-1.8 2.3-1.9l1.5-.1v-.4c0-.7-.4-1.1-1.2-1.1-.6 0-1.1.2-1.6.6l-.5-.8c.6-.5 1.3-.8 2.2-.8 1.4 0 2.2.7 2.2 2zm-1.1-2.7-1.3.1c-.9.1-1.3.4-1.3.9 0 .6.4.9 1 .9.9 0 1.6-.6 1.6-1.4z"/></svg>`,
  wholeWord: (s = 14) =>
    `<svg width="${s}" height="${s}" viewBox="0 0 16 16" fill="currentColor"><path d="M0 11h1v2h14v-2h1v3H0z"/><path d="M6.8 10.5h-1v-.6c-.4.5-.9.7-1.6.7-1 0-1.6-.6-1.6-1.4 0-.9.7-1.5 2-1.6l1.2-.1v-.3c0-.6-.3-.9-1-.9-.5 0-.9.2-1.3.5l-.4-.7c.5-.4 1.1-.6 1.8-.6 1.2 0 1.9.6 1.9 1.7zm-1-2.3-1 .1c-.7.1-1.1.3-1.1.8 0 .4.3.7.8.7.8 0 1.3-.5 1.3-1.2zM9 10.5H8V3h1v3.6c.4-.5.9-.8 1.6-.8 1.2 0 2 1 2 2.4 0 1.5-.8 2.5-2.1 2.5-.6 0-1.1-.3-1.5-.8zm0-1.9c0 .7.5 1.3 1.3 1.3s1.3-.6 1.3-1.6-.4-1.6-1.2-1.6S9 7.3 9 8.1z"/></svg>`,
  regex: (s = 14) => `<svg width="${s}" height="${s}" viewBox="0 0 16 16" fill="currentColor"><path d="M10.5 1.5h1v2.3l2-1.2.5.9-2 1.1 2 1.1-.5.9-2-1.2v2.3h-1V5.4l-2 1.2-.5-.9 2-1.1-2-1.1.5-.9 2 1.2zM2 11h3v3H2z"/></svg>`,
  replaceAll: (s = 14) => `<svg width="${s}" height="${s}" viewBox="0 0 16 16" fill="currentColor"><path d="M11.6 2.7 10.5 1.6l.7-.7 2.3 2.3-2.3 2.3-.7-.7 1.1-1.1H9.5a2 2 0 0 0-2 2v.5h-1v-.5a3 3 0 0 1 3-3zM1 9h6v1H1zm0 2h6v1H1zm0 2h6v1H1zm8-4h6v6H9zm1 1v4h4v-4z"/></svg>`,
  replaceOne: (s = 14) => `<svg width="${s}" height="${s}" viewBox="0 0 16 16" fill="currentColor"><path d="M11.6 2.7 10.5 1.6l.7-.7 2.3 2.3-2.3 2.3-.7-.7 1.1-1.1H9.5a2 2 0 0 0-2 2v.5h-1v-.5a3 3 0 0 1 3-3zM3 9h4v1H3zm6 0h4v5H9zm1 1v3h2v-3zM3 11h4v1H3zm0 2h4v1H3z"/></svg>`,
} satisfies Record<string, (s?: number) => string>;
