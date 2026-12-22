// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The types of the terminals' test page (testing/terminal-page.js): declarations only.

export type Fn = (...args: unknown[]) => unknown;

/** A keydown as the fake terminal hands it to the page's key handler. */
export interface KeyEvent {
  type: string;
  key?: string;
  ctrlKey: boolean;
  altKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  keyCode: number;
  isComposing: boolean;
  prevented?: boolean;
  preventDefault?: () => void;
  _handled?: boolean;
}

export interface MenuItem {
  head?: unknown;
  label: string;
  onClick(): unknown;
}

export interface SearchResult {
  resultIndex: number;
  resultCount: number;
}

export interface SearchOptions {
  incremental?: boolean;
  decorations?: unknown;
}

export type HandlerKind = 'data' | 'resize' | 'title' | 'scroll';
