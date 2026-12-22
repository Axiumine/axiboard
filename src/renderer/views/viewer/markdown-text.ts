// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page's Markdown parser, as the viewer calls it.
import { pageMarked } from '../../app/page-vendors';
import type { PageMarked } from '../../app/page-vendors';
import { present } from '../../../common/present';

/** The HTML of a Markdown text: the page's parser answers text, never a promise, when it is not asked to be async (the overload says so). */
function markdownText(text: string, options?: Parameters<PageMarked['parse']>[1]): string;
function markdownText(text: string, options?: Parameters<PageMarked['parse']>[1]): unknown {
  return present(pageMarked(), 'Markdown parser').parse(text, options);
}

export { markdownText };
