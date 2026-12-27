// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The line that names the open pull requests (merge requests) changing the same files (overlap.tsx), and where the two
// pages draw it: only on an open one.
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { Overlaps } from '../../../common/pr-overlap';
import { present } from '../../../common/present';
import { flush } from '../../../../testing/gitlab-mrs-kit';
import { PrdConversation } from './conversation';
import { PullOverlap } from './overlap';
import type { OverlapAsk } from './overlap';

afterEach(() => {
  cleanup();
  Reflect.deleteProperty(window, 'api');
});

const found = (count: number, incomplete = false): Overlaps => ({
  ok: true,
  incomplete,
  items: Array.from({ length: count }, (_, i) => ({ number: 12 + i, title: 'Add meeting filters', url: `https://example.test/${12 + i}`, files: i ? ['a.ts'] : ['a.ts', 'b.ts', 'c.ts'] })),
});

function api(answer: () => Promise<unknown>) {
  const fake = { getOverlappingPulls: vi.fn(answer), openExternal: vi.fn(() => Promise.resolve()) };
  Object.assign(window, { api: fake });
  return fake;
}

let next = 0;
/** A pull request no other test asked about: what was drawn is kept by number. */
const fresh = (forge: OverlapAsk['forge'] = 'github'): OverlapAsk => ({ forge, remote: 'origin', number: ++next });

async function draw(ask: OverlapAsk) {
  const view = render(<PullOverlap projectId="p1" folder="/repo" ask={ask} />);
  await flush();
  return view;
}

describe('the line', () => {
  test('is closed, and opens to each pull request, its files and its link', async () => {
    const fake = api(() => Promise.resolve(found(2)));
    const ask = fresh();
    const { container } = await draw(ask);
    expect(fake.getOverlappingPulls).toHaveBeenCalledWith('p1', '/repo', ask);
    const details = container.querySelector('details');
    expect(details?.open).toBe(false);
    expect(container.querySelector('summary')?.textContent).toBe('2 open pull requests change the same files');
    expect(container.textContent).toContain('#12 Add meeting filters · 3 shared files');
    expect(container.textContent).toContain('#13 Add meeting filters · 1 shared file');
    expect([...container.querySelectorAll('li')].map((li) => li.textContent)).toEqual(['a.ts', 'b.ts', 'c.ts', 'a.ts']);
    expect(container.textContent).not.toMatch(/conflict|compared/i);
    fireEvent.click(present(container.querySelector('button'), 'link'));
    expect(fake.openExternal).toHaveBeenCalledWith('https://example.test/12');
  });

  test('speaks of merge requests on GitLab, and says when not everything was compared', async () => {
    api(() => Promise.resolve(found(1, true)));
    const { container } = await draw(fresh('gitlab'));
    expect(container.querySelector('summary')?.textContent).toBe('1 open merge request changes the same files');
    expect(container.textContent).toContain('!12 Add meeting filters');
    expect(container.textContent).toContain('Not every open merge request and file was compared.');
  });

  test('a page painted again shows it at once, open as it was left', async () => {
    const fake = api(() => Promise.resolve(found(1)));
    const ask = fresh();
    const first = await draw(ask);
    const details = present(first.container.querySelector('details'), 'details');
    act(() => {
      details.open = true;
      fireEvent(details, new Event('toggle'));
    });
    first.unmount();
    fake.getOverlappingPulls.mockReturnValue(new Promise(() => {}));
    const again = render(<PullOverlap projectId="p1" folder="/repo" ask={ask} />);
    expect(again.container.querySelector('details')?.open).toBe(true);
  });

  test('the switch turned off takes it away at once, and a page painted again does not bring it back', async () => {
    let change: (event: unknown) => void = () => {};
    const fake = api(() => Promise.resolve(found(1)));
    Object.assign(fake, {
      onGlobalSettingsChanged: (cb: (event: unknown) => void) => {
        change = cb;
      },
    });
    const ask = fresh();
    const first = await draw(ask);
    act(() => {
      change({ settings: { overlappingPulls: true } });
    });
    expect(first.container.querySelector('details')).not.toBeNull();
    act(() => {
      change({ settings: { overlappingPulls: false } });
    });
    expect(first.container.innerHTML).toBe('');
    first.unmount();
    fake.getOverlappingPulls.mockReturnValue(new Promise(() => {}));
    expect(render(<PullOverlap projectId="p1" folder="/repo" ask={ask} />).container.innerHTML).toBe('');
  });

  test.each([
    ['nothing shared', () => Promise.resolve(found(0, true))],
    ['a failure of GitHub', () => Promise.resolve({ error: 'Bad Gateway' })],
    ['no answer', () => Promise.resolve(null)],
    ['a call that rejects', () => Promise.reject(new Error('gone'))],
  ])('%s draws nothing', async (_name, answer) => {
    api(answer);
    expect((await draw(fresh())).container.innerHTML).toBe('');
  });

  test('an answer that comes after the page is gone is kept, not drawn', async () => {
    let give: (value: Overlaps) => void = () => {};
    api(
      () =>
        new Promise<Overlaps>((resolve) => {
          give = resolve;
        }),
    );
    const ask = fresh();
    const view = render(<PullOverlap projectId="p1" folder="/repo" ask={ask} />);
    view.unmount();
    give(found(1));
    await flush();
    api(() => new Promise(() => {}));
    expect(render(<PullOverlap projectId="p1" folder="/repo" ask={ask} />).container.querySelector('details')).not.toBeNull();
  });
});

test.each([
  ['OPEN', 'line'],
  ['MERGED', ''],
])('the conversation of a pull request that is %s shows "%s"', (state, shown) => {
  const view = render(<PrdConversation conv={{ pr: { state }, items: [], threads: [] }} pr={{ number: 1, state }} d={{ openThreads: new Set(), shownHidden: new Set(), editors: new Set() }} drafts={new Map()} overlap={<b id="slot">line</b>} />);
  expect(view.container.querySelector('#slot')?.textContent ?? '').toBe(shown);
});
