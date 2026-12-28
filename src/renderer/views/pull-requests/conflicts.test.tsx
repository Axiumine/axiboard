// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The button that shows the conflicts of a pull request or merge request (conflicts.tsx), and where the two pages draw
// it: only on an open one that has conflicts.
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { ConflictFile, ConflictsAsk } from '../../../common/pull-conflicts';
import { present } from '../../../common/present';
import { flush, head, makeCtl, ctxOf, setUpWorld, tearDownWorld } from '../../../../testing/gitlab-mrs-kit';
import { Overview } from '../gitlab/mrs/Overview';
import { PullConflicts } from './conflicts';
import { PrdConversation } from './conversation';

afterEach(() => {
  cleanup();
  tearDownWorld();
});

function api(answer: () => Promise<unknown>) {
  const fake = { getPullConflicts: vi.fn(answer) };
  Object.assign(window, { api: fake });
  return fake;
}

let next = 0;
/** A request no other test asked about: what was read is kept by number. */
const fresh = (): ConflictsAsk => ({ forge: 'github', remote: 'origin', number: ++next, base: 'main' });

const draw = (ask: ConflictsAsk) => render(<PullConflicts projectId="p1" folder="/repo" head="abc" ask={ask} />);

async function press(container: HTMLElement, name = 'conflicts') {
  act(() => {
    fireEvent.click(present(container.querySelector<HTMLElement>(`[data-act="${name}"]`), name));
  });
  await flush();
}

const file = (path: string, extra: Partial<ConflictFile> = {}): ConflictFile => ({ path, messages: [`CONFLICT in ${path}`], blocks: [{ line: 2, before: ['a'], ours: ['M'], base: null, theirs: ['S'], after: ['c'] }], ...extra });

describe('the button', () => {
  test('reads nothing until it is pressed, then shows each file and both sides', async () => {
    const fake = api(() => Promise.resolve({ ok: true, files: [file('src/a.ts')], more: 0 }));
    const ask = fresh();
    const { container, unmount } = draw(ask);
    expect(fake.getPullConflicts).not.toHaveBeenCalled();
    await press(container);
    expect(fake.getPullConflicts).toHaveBeenCalledWith('p1', '/repo', ask);
    expect(container.querySelector('summary')?.textContent).toBe('src/a.ts');
    expect(container.querySelector('details')?.open).toBe(true);
    expect(container.querySelector('.git-diff-line.code.pr-conflict-ours')?.textContent).toBe('M');
    expect(container.querySelector('.git-diff-line.code.pr-conflict-theirs')?.textContent).toBe('S');
    expect(container.textContent).toContain('CONFLICT in src/a.ts');
    expect(container.textContent).not.toContain('Common ancestor');
    // Painted again, it is as it was left, and nothing is read twice.
    unmount();
    const again = draw(ask);
    await flush();
    expect(again.container.querySelector('summary')?.textContent).toBe('src/a.ts');
    expect(fake.getPullConflicts).toHaveBeenCalledTimes(1);
    await press(again.container, 'conflicts-again');
    expect(fake.getPullConflicts).toHaveBeenCalledTimes(2);
    await press(again.container);
    expect(again.container.querySelector('summary')).toBeNull();
  });

  test('says why a file has no lines, what is left out, and keeps many files closed', async () => {
    const files = [
      file('bin', { blocks: [], note: 'binary' }),
      file('big', { blocks: [], note: 'too-large' }),
      file('gone', { blocks: [], note: 'no-text' }),
      file('cut', { cut: true, blocks: [{ line: 1, before: [], ours: ['o'], base: ['was'], theirs: ['t'], after: [] }] }),
      ...Array.from({ length: 8 }, (_, i) => file(`f${i}`)),
    ];
    api(() => Promise.resolve({ ok: true, files, more: 4 }));
    const { container } = draw(fresh());
    await press(container);
    for (const words of ['A binary file', 'too large to show', 'No lines to show', 'Common ancestor', 'Not every conflict of this file is shown.', 'Conflicting files not shown: 4.']) expect(container.textContent).toContain(words);
    expect(container.querySelector('details')?.open).toBe(false);
  });

  test('says when git merges with no conflict', async () => {
    api(() => Promise.resolve({ ok: true, files: [], more: 0 }));
    const { container } = draw(fresh());
    await press(container);
    expect(container.textContent).toContain('Git merges this branch into main with no conflict.');
  });

  test.each([
    ['a failure of main', () => Promise.resolve({ error: 'no network' }), 'no network'],
    ['a refused call', () => Promise.reject(new Error('refused')), 'refused'],
    ['no answer', () => Promise.resolve(null), 'No answer from Axiboard.'],
  ])('shows %s', async (_name, answer, words) => {
    api(answer);
    const { container } = draw(fresh());
    await press(container);
    expect(container.querySelector('.is-error')?.textContent).toContain(words);
  });

  test('an answer that arrives after the page is gone is kept for the next one', async () => {
    let give: (value: unknown) => void = () => {};
    const fake = api(
      () =>
        new Promise((resolve) => {
          give = resolve;
        }),
    );
    const ask = fresh();
    const first = draw(ask);
    await press(first.container);
    expect(first.container.textContent).toContain('Fetching the two branches');
    first.unmount();
    give({ ok: true, files: [], more: 0 });
    await flush();
    const second = draw(ask);
    await flush();
    expect(second.container.textContent).toContain('with no conflict');
    expect(fake.getPullConflicts).toHaveBeenCalledTimes(1);
  });
});

describe('the pages', () => {
  const conversation = (mergeable: string, state: string) =>
    render(<PrdConversation conv={{ pr: { state, mergeable }, items: [], threads: [] }} pr={{ number: 1, state: 'OPEN', base: 'main' }} d={{ openThreads: new Set(), shownHidden: new Set(), editors: new Set() }} drafts={new Map()} conflicts={<b id="conflicts-here" />} />).container.querySelector('#conflicts-here');

  test('a pull request has it when it is open and conflicting', () => {
    expect(conversation('CONFLICTING', 'OPEN')).not.toBeNull();
    expect(conversation('MERGEABLE', 'OPEN')).toBeNull();
    expect(conversation('CONFLICTING', 'MERGED')).toBeNull();
  });

  test.each([
    [{ hasConflicts: true }, true],
    [{ hasConflicts: false }, false],
    [{ hasConflicts: true, state: 'merged' as const }, false],
  ])('a merge request with %o has it: %s', async (extra, shown) => {
    setUpWorld();
    const { ctl } = makeCtl();
    const { container } = render(<Overview ctx={ctxOf(ctl, { head: head(extra) })} />);
    await flush();
    expect(container.querySelector('[data-act="conflicts"]') !== null).toBe(shown);
  });
});
