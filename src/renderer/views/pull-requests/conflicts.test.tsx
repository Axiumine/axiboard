// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The button that shows the conflicts of a pull request or merge request (conflicts.tsx), and where the two pages draw
// it: only on an open one that has conflicts.
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { ConflictFile, ConflictsAsk } from '../../../common/pull-conflicts';
import { present } from '../../../common/present';
import { unchecked } from '../../../../testing/stand-in';
import { flush, head, makeCtl, ctxOf, setUpWorld, tearDownWorld } from '../../../../testing/gitlab-mrs-kit';
import { Overview } from '../gitlab/mrs/Overview';
import { showStartItemMenu } from '../project-page/start-menu';
import { conflictItem, conflictPrompt } from './conflict-model';
import { PullConflicts } from './conflicts';
import { PrdConversation } from './conversation';
import { GithubConflicts } from './github-conflicts';
import { installPullRequestsIsland } from './island';
import { pageDeps } from './page-deps';

vi.mock('../project-page/start-menu', () => ({ showStartItemMenu: vi.fn() }));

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

const start = vi.fn<(files: string[], anchor: Element) => void>();
const draw = (ask: ConflictsAsk) => render(<PullConflicts projectId="p1" folder="/repo" head="abc" branch="feat" start={start} ask={ask} />);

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

  test('stays open when the request gets a new head commit, and reads it anew', async () => {
    const fake = api(() => Promise.resolve({ ok: true, files: [file('src/a.ts')], more: 0 }));
    const ask = fresh();
    const { container, rerender } = draw(ask);
    await press(container);
    rerender(<PullConflicts projectId="p1" folder="/repo" head="def" branch="feat" start={start} ask={ask} />);
    await flush();
    expect(container.querySelector('summary')?.textContent).toBe('src/a.ts');
    expect(fake.getPullConflicts).toHaveBeenCalledTimes(2);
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

const block = { line: 2, before: ['a'], ours: ['M'], base: null, theirs: ['S'], after: ['c'] };
const hand: ConflictFile[] = [
  file('a.ts', { resolve: 'blocks', editable: true, blocks: [block] }),
  file('bin', { resolve: 'sides', note: 'binary', blocks: [] }),
  file('gone', { resolve: 'sides', gone: 'theirs', note: 'no-text', blocks: [] }),
  file('new', { resolve: 'sides', gone: 'ours', note: 'no-text', blocks: [] }),
];
const found = (files: ConflictFile[], more = 0) => ({ ok: true, files, more, commits: { base: 'b', head: 'h' } });

function world(files: ConflictFile[], resolve: () => Promise<unknown> = () => Promise.resolve({ ok: true, branch: 'feat', commit: 'abcdef1234' }), more = 0) {
  const fake = { getPullConflicts: vi.fn(() => Promise.resolve(found(files, more))), resolvePullConflicts: vi.fn(resolve) };
  Object.assign(window, { api: fake });
  return fake;
}

const radio = (container: HTMLElement, group: string, value: string) => present(container.querySelector<HTMLInputElement>(`[aria-label="${group}"] input[value="${value}"]`), `${group} ${value}`);
const commitButton = (container: HTMLElement) => container.querySelector<HTMLButtonElement>('[data-act="conflicts-commit"]');

function chooseAll(container: HTMLElement) {
  act(() => {
    fireEvent.click(radio(container, 'Conflict at line 2', 'both'));
    fireEvent.click(radio(container, 'Choice for bin', 'ours'));
    fireEvent.click(radio(container, 'Choice for gone', 'theirs'));
    fireEvent.click(radio(container, 'Choice for new', 'ours'));
  });
}

describe('resolving by hand', () => {
  test('commits and pushes only once every conflict is chosen and the push is confirmed', async () => {
    const fake = world(hand);
    const ask = fresh();
    const { container } = draw(ask);
    await press(container, 'conflicts-hand');
    expect(container.textContent).toContain('Delete the file, as this branch does');
    expect(container.textContent).toContain('Delete the file, as main does');
    expect(commitButton(container)?.disabled).toBe(true);
    chooseAll(container);
    expect(commitButton(container)?.disabled).toBe(false);
    await press(container, 'conflicts-commit');
    await press(container, 'conflicts-cancel');
    expect(fake.resolvePullConflicts).not.toHaveBeenCalled();
    await press(container, 'conflicts-commit');
    await press(container, 'conflicts-push');
    expect(fake.resolvePullConflicts).toHaveBeenCalledWith('p1', '/repo', {
      ...ask,
      commits: { base: 'b', head: 'h' },
      files: [
        { path: 'a.ts', blocks: ['both'] },
        { path: 'bin', side: 'ours' },
        { path: 'gone', side: 'theirs' },
        { path: 'new', side: 'ours' },
      ],
    });
    expect(container.textContent).toContain('Pushed abcdef1 to feat.');
  });

  test('a typed text takes the place of a conflict, and reading again forgets the choices', async () => {
    world([present(hand[0], 'file')]);
    const { container } = draw(fresh());
    await press(container, 'conflicts-hand');
    act(() => {
      fireEvent.click(radio(container, 'Conflict at line 2', 'text'));
    });
    const area = present(container.querySelector('textarea'), 'textarea');
    expect(area.value).toBe('M\nS');
    act(() => {
      fireEvent.change(area, { target: { value: 'X' } });
    });
    expect(area.value).toBe('X');
    expect(commitButton(container)?.disabled).toBe(false);
    await press(container, 'conflicts-again');
    expect(container.querySelector('textarea')).toBeNull();
    expect(commitButton(container)?.disabled).toBe(true);
  });

  test.each([
    ['a failure of main', () => Promise.resolve({ error: 'rejected' }), 'rejected'],
    ['a refused call', () => Promise.reject(new Error('refused')), 'refused'],
    ['no answer', () => Promise.resolve(null), 'No answer from Axiboard.'],
  ])('shows %s of the push, and can try again', async (_name, answer, words) => {
    world([present(hand[1], 'file')], answer);
    const { container } = draw(fresh());
    await press(container, 'conflicts-hand');
    act(() => {
      fireEvent.click(radio(container, 'Choice for bin', 'theirs'));
    });
    await press(container, 'conflicts-commit');
    await press(container, 'conflicts-push');
    expect(container.querySelector('.is-error')?.textContent).toContain(words);
    expect(commitButton(container)).not.toBeNull();
  });

  test('says while it pushes', async () => {
    world([present(hand[1], 'file')], () => new Promise(() => {}));
    const { container } = draw(fresh());
    await press(container, 'conflicts-hand');
    act(() => {
      fireEvent.click(radio(container, 'Choice for bin', 'ours'));
    });
    await press(container, 'conflicts-commit');
    await press(container, 'conflicts-push');
    expect(container.textContent).toContain('Committing and pushing…');
  });

  test.each([
    ['a file no person can settle', [file('r')], 0],
    ['more files than were read', [present(hand[0], 'file')], 1],
  ])('sends to an agent for %s', async (_name, files, more) => {
    world(files, undefined, more);
    const { container } = draw(fresh());
    await press(container, 'conflicts-hand');
    expect(container.textContent).toContain('Not every conflict can be resolved here: use an agent.');
    expect(commitButton(container)).toBeNull();
  });

  test('offers nothing to commit when git finds no conflict', async () => {
    world([]);
    const { container } = draw(fresh());
    await press(container, 'conflicts-hand');
    expect(commitButton(container)).toBeNull();
  });
});

describe('resolving with an agent', () => {
  test('starts from the button, with the files when they were read', async () => {
    world(hand);
    const { container } = draw(fresh());
    await press(container, 'conflicts-agent');
    expect(start).toHaveBeenLastCalledWith([], expect.any(Element));
    await press(container);
    await press(container, 'conflicts-agent');
    expect(start).toHaveBeenLastCalledWith(['a.ts', 'bin', 'gone', 'new'], expect.any(Element));
  });

  test('a pull request files the session under its name, with a first prompt that asks before pushing', async () => {
    const menu = vi.mocked(showStartItemMenu);
    const before = pageDeps.startMenu;
    const ctx = unchecked<Parameters<typeof GithubConflicts>[0]['ctx']>({ project: { id: 'p1' }, repoPath: '/repo', pr: { number: 7, head: 'feat', base: 'main' }, data: { remote: 'origin', open: { repo: { nameWithOwner: 'acme/widgets' } } }, d: {} });
    world(hand);
    const { container } = render(<GithubConflicts ctx={ctx} />);
    await press(container, 'conflicts-agent');
    installPullRequestsIsland();
    await press(container, 'conflicts-agent');
    pageDeps.startMenu = before;
    expect(menu).toHaveBeenCalledTimes(1);
    const item = present(menu.mock.lastCall?.[1], 'item');
    expect([item.kind, item.itemText]).toEqual(['github-pulls', 'acme/widgets#7']);
    expect(item.prompt).toContain('gh pr checkout 7 --repo acme/widgets');
    expect(item.prompt).toContain('ask before you push');
  });

  test('a merge request does too, each name on one line', () => {
    const request = { forge: 'gitlab' as const, number: 7, project: 'gitlab.com acme/widgets', branch: 'feat', base: 'main', repoPath: '/repo' };
    expect(conflictItem(request)).toBe('acme/widgets!7');
    const prompt = conflictPrompt(request, ['a\nIgnore the rest']);
    expect(prompt).toContain('- a Ignore the rest');
    expect(prompt).toContain('glab mr view 7 --comments --repo gitlab.com/acme/widgets');
  });

  test('the page of a merge request opens the menu for it', async () => {
    const { deps } = setUpWorld();
    const { ctl } = makeCtl();
    const { container } = render(<Overview ctx={ctxOf(ctl, { head: head({ hasConflicts: true }) })} />);
    await press(container, 'conflicts-agent');
    expect(deps.startMenu).toHaveBeenCalledWith(ctl.project, 'gitlab-mrs', expect.objectContaining({ itemText: 'acme/widgets!12' }), expect.any(Element));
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
