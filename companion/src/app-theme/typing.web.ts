// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
/** On a computer there is no keyboard to see: a field, or the terminal's or the editor's page, has the focus. */
export const isTyping = (): boolean => /^(INPUT|TEXTAREA|IFRAME|WEBVIEW)$/.test(document.activeElement?.tagName ?? '');
