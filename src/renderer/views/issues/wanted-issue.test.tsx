// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The issue asked for from elsewhere (wanted-issue.ts): its page is read now, and tells whether it is still open.
// Run: npx vitest run src/renderer/views/issues/wanted-issue.test.tsx
import { expect, test, vi } from 'vitest';
import { showWantedIssue } from './wanted-issue';

type Detail = ReturnType<Parameters<typeof showWantedIssue>[1]['detail']>;
const detail = (part: Partial<Detail>): Detail => ({ head: null, error: null, loading: false, ...part });

test.each<[string, Detail, { isGone: boolean; says: string[]; isLeft?: boolean }]>([
  ['open, only its page is shown', detail({ head: { state: 'OPEN' } }), { isGone: false, says: [] }],
  ['asked for again meanwhile, the later one tells', detail({ loading: true }), { isGone: false, says: [] }],
  ['closed, it is said', detail({ head: { state: 'CLOSED' } }), { isGone: true, says: ['#7 is no longer open.'] }],
  ['closed, with its page left meanwhile, nothing is said', detail({ head: { state: 'CLOSED' } }), { isGone: true, says: [], isLeft: true }],
  ['one that cannot be read says why in its page', detail({ error: 'Not found' }), { isGone: true, says: [] }],
  ['one that was read before, and cannot be now, is not known to be open', detail({ head: { state: 'OPEN' }, error: 'Not found' }), { isGone: true, says: [] }],
])('%s', async (_name, read, { isGone, says, isLeft = false }) => {
  const onGone = vi.fn();
  const said: string[] = [];
  let isOpened = false;
  await showWantedIssue(
    { number: 7, onGone },
    {
      open: () => {
        isOpened = true;
        return Promise.resolve();
      },
      detail: () => {
        expect(isOpened).toBe(true);
        return read;
      },
      isShown: () => !isLeft,
      say: (text) => {
        said.push(text);
      },
    },
  );
  expect(onGone).toHaveBeenCalledTimes(isGone ? 1 : 0);
  expect(said).toEqual(says);
});
