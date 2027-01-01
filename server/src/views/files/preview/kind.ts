// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which files have a preview beside their source: Markdown, JSON and HTML, as the desktop's viewer has them.

export type PreviewKind = 'markdown' | 'json' | 'html';

const KINDS: readonly (readonly [RegExp, PreviewKind])[] = [
  [/\.(?:md|mdx|markdown)$/i, 'markdown'],
  [/\.jsonc?$/i, 'json'],
  [/\.html?$/i, 'html'],
];

export const previewKind = (name: string): PreviewKind | null => KINDS.find(([pattern]) => pattern.test(name))?.[1] ?? null;
