// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { beforeEach, expect, it, jest } from '@jest/globals';

import type * as Link from '../draft-link';

// The draft of a session's field goes to the improver in a window of its own, and the rewrite comes back. On a computer
// they are two pages, each with drafts of its own.

const mockDrafts: Record<string, string> = {};
const mockReplace = jest.fn<(id: string, text: string) => void>();
jest.mock('@/sessions/drafts', () => ({ getDraft: (id: string) => ({ text: mockDrafts[id] ?? '' }) }));
jest.mock('@/dictation/dictation', () => ({ replaceDraft: (id: string, text: string) => mockReplace(id, text) }));

type Hear = (event: { data: unknown }) => void;
/** Every page hears the others, and never itself. */
const pages = new Set<FakeChannel>();
class FakeChannel {
  hears = new Set<Hear>();
  constructor() {
    pages.add(this);
  }
  addEventListener(_type: string, hear: Hear) {
    this.hears.add(hear);
  }
  removeEventListener(_type: string, hear: Hear) {
    this.hears.delete(hear);
  }
  postMessage(data: unknown) {
    for (const page of pages) if (page !== this) for (const hear of [...page.hears]) hear({ data });
  }
}

function page(): typeof Link {
  let link: typeof Link;
  jest.isolateModules(() => {
    link = jest.requireActual<typeof Link>('../draft-link.web');
  });
  return link!;
}

beforeEach(() => {
  pages.clear();
  Object.assign(globalThis, { BroadcastChannel: FakeChannel });
  for (const id of Object.keys(mockDrafts)) delete mockDrafts[id];
  mockReplace.mockClear();
});

it('on a computer, only the window that opened the improver gives its text and takes the rewrite', async () => {
  const main = page();
  page().offerDraft('other');
  const improver = page();
  mockDrafts.s1 = 'fix teh cart';
  main.offerDraft('s1');
  main.offerDraft('s1');
  expect(await improver.readDraft('s1')).toBe('fix teh cart');
  improver.putDraft('s1', 'Fix the cart.');
  expect(mockReplace.mock.calls).toEqual([['s1', 'Fix the cart.']]);
});

it('on a computer, starts empty when the window with the field is gone', async () => {
  jest.useFakeTimers();
  const text = page().readDraft('s1');
  jest.advanceTimersByTime(1000);
  expect(await text).toBe('');
  jest.useRealTimers();
});

it('on a phone every window has the same drafts', async () => {
  const link = jest.requireActual<typeof Link>('../draft-link');
  mockDrafts.s1 = 'fix it';
  link.offerDraft('s1');
  expect(await link.readDraft('s1')).toBe('fix it');
  link.putDraft('s1', 'Fix it.');
  expect(mockReplace.mock.calls).toEqual([['s1', 'Fix it.']]);
});
