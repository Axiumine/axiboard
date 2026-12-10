// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// renderToStaticMarkup of a Git Graph component for the tests (D2b), with a
// jsdom document as the global one while it renders: the icons beside React
// siblings are parsed from their SVG string by Icon, which needs a DOM, and the
// node tests have none (a stand-in `document` at best).
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

let dom: { window: { document: unknown } } | null = null;

export function staticMarkup(node: ReactElement): string {
  const holder = globalThis as unknown as { document?: { createElement?: (tag: string) => object } };
  // A page with a real DOM (a jsdom test environment) is used as it is.
  if (holder.document && typeof holder.document.createElement === 'function' && 'content' in holder.document.createElement('template')) return renderToStaticMarkup(node);
  const before = holder.document;
  if (!dom) {
    const { JSDOM } = require('jsdom') as { JSDOM: new (html: string) => { window: { document: unknown } } };
    dom = new JSDOM('<!doctype html><html><body></body></html>');
  }
  holder.document = dom.window.document as never;
  try {
    return renderToStaticMarkup(node);
  } finally {
    if (before === undefined) delete holder.document;
    else holder.document = before;
  }
}
