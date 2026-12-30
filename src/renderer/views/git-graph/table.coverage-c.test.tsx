// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git Graph table's rows (table.tsx): what a row draws of a commit, a stash and the Uncommitted Changes, with the
// avatars, ticks, marks and tooltips, and the ref pills of a commit.
import { fireEvent, render } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { GitGraphRefPills, GitGraphRepoCell, GitGraphRow, gitGraphShowCols } from './table';
import type { GgRow, GgState } from './types';
import { makeState, project, row } from './table.scenarios';
import { first as firstMatch } from '../../../../testing/must';
import { firstOf } from '../../../../testing/git-graph/kit';
import { wireGitGraph } from '../../app/wire/git-graph';
import { wireProjectPage } from '../../app/wire/project-page';

wireProjectPage();

wireGitGraph();

afterEach(() => {
  vi.restoreAllMocks();
});

describe('a row', () => {
  const draw = (state: GgState, r: GgRow, props: Partial<Parameters<typeof GitGraphRow>[0]> = {}) => {
    const showCols = gitGraphShowCols(project, state);
    return render(<GitGraphRow row={r} state={state} showCols={showCols} index={0} {...props} />);
  };

  test('a commit shows its pills, subject, date, author with an avatar placeholder, and short hash', () => {
    const state = makeState([]);
    state.globalFetchAvatars = true;
    state.dateFormat = 'iso';
    const r = row('abc1234567', { refs: { heads: [{ name: 'main' }], remotes: [], tags: ['v1'] } });
    const { container } = draw(state, r);
    expect(container.querySelector('.gg-row')?.getAttribute('data-gg-kind')).toBe('commit');
    expect(container.querySelector('.gg-cell-date')?.textContent).toBe('2026-01-02 03:04');
    expect(container.querySelector('.gg-cell-author')?.textContent).toBe('AAda');
    expect(container.querySelector('.gg-avatar-placeholder')).not.toBeNull();
    expect(container.querySelector('.gg-cell-commit')?.textContent).toBe('abc1234');
    expect([...container.querySelectorAll('.gg-pill')].map((p) => p.getAttribute('data-gg-kind'))).toEqual(['branch', 'tag']);
    expect(container.querySelector('.gg-subject')?.textContent).toBe('subject abc1234567');
  });

  test('the commit date shows when the state asks for it, and a hash without a short one is cut to eight', () => {
    const state = makeState([]);
    state.dateType = 'commit';
    state.dateFormat = 'iso-date-only';
    const { container } = draw(state, row('0123456789abcdef', { shortHash: undefined, authorName: undefined }));
    expect(container.querySelector('.gg-cell-date')?.textContent).toBe('2027-02-03');
    expect(container.querySelector('.gg-cell-commit')?.textContent).toBe('01234567');
    expect(container.querySelector('.gg-cell-author')?.textContent).toBe('');
  });

  test('an avatar that is known shows as an image; a row without a hash still draws', () => {
    const state = makeState([]);
    state.globalFetchAvatars = true;
    state.avatarCache = new Map([['ada@example.org', 'https://img.example/ada.png']]);
    const { container } = draw(state, row('h1'));
    expect(container.querySelector('img.gg-avatar')?.getAttribute('src')).toBe('https://img.example/ada.png');
    const bare = draw(state, { hash: '', kind: 'commit' });
    expect(bare.container.querySelector('.gg-cell-commit')?.textContent).toBe('');
  });

  test('the repository cell of a History of several repositories: a name in its color, or an empty cell', () => {
    const state = makeState([]);
    const withMeta = render(<GitGraphRow row={row('h1', { repoPath: '/w/a' })} state={state} index={0} showCols={{ date: true, repoMeta: { '/w/a': { name: 'alpha', color: '#123456', title: '/w/a' } } }} />);
    const cell = firstMatch(withMeta.container, '.gg-cell-repo');
    expect(cell.textContent).toBe('alpha');
    expect(cell.title).toBe('/w/a');
    expect(cell.style.getPropertyValue('--repo-color')).toBe('#123456');
    const noColor = render(<GitGraphRepoCell meta={{ name: 'beta', color: '', title: '' }} />);
    expect(noColor.container.querySelector('.gg-cell-repo')?.getAttribute('style')).toBeNull();
    expect(noColor.container.querySelector('.gg-cell-repo')?.getAttribute('title')).toBe('beta');
    const none = render(<GitGraphRepoCell meta={null} />);
    expect(none.container.querySelector('.gg-cell-repo')?.textContent).toBe('');
    const other = render(<GitGraphRow row={row('h2', { repoPath: '/w/x' })} state={state} index={0} showCols={{ repoMeta: {} }} />);
    expect(other.container.querySelector('.gg-cell-repo')?.textContent).toBe('');
  });

  test('the Uncommitted Changes row has a star for its author and commit, and no pills', () => {
    const state = makeState([]);
    const { container } = draw(state, row('#uncommitted', { kind: 'uncommitted' }));
    expect(container.querySelector('.gg-row')?.className).toContain('gg-row-uncommitted');
    expect(container.querySelector('.gg-cell-author')?.textContent).toBe('*');
    expect(container.querySelector('.gg-cell-commit')?.textContent).toBe('*');
    expect(container.querySelector('.gg-pill')).toBeNull();
    expect(container.querySelector('.gg-cell-date')?.textContent).not.toBe('');
  });

  test('a stash has its badge, which takes the tooltip on a hover; only the first hover of a draw is remembered', () => {
    const state = makeState([]);
    const r = row('s1', { kind: 'stash', stashIndex: 3 });
    const { container } = draw(state, r, { draw: 1 });
    const badge = firstMatch(container, '.gg-stash-badge');
    expect(badge.textContent).toBe('stash@{3}');
    expect(badge.title).toBe('Stash');
    fireEvent.mouseEnter(badge);
    expect(badge.title).toBe('subject s1');
    fireEvent.mouseEnter(badge);
    expect(badge.title).toBe('subject s1');
    const noHover = draw(state, r);
    const plain = firstMatch(noHover.container, '.gg-stash-badge');
    fireEvent.mouseEnter(plain);
    expect(plain.title).toBe('Stash');
    expect(noHover.container.querySelector('.gg-row')?.getAttribute('title')).toBeNull();
  });

  test("a hover over the row gives it the commit's subject, or the HEAD line", () => {
    const state = makeState([]);
    const first = draw(state, row('h1', { isHead: true }), { draw: 4 });
    const el = firstMatch(first.container, '.gg-row');
    expect(el.title).toBe('');
    fireEvent.mouseEnter(el);
    expect(el.title).toBe('HEAD — the currently checked-out commit');
    const second = draw(state, row('h2', { subject: undefined }), { draw: 4 });
    const el2 = firstMatch(second.container, '.gg-row');
    fireEvent.mouseEnter(el2);
    expect(el2.title).toBe('');
  });

  test('selected, compared, ticked, found and flashing rows say so; a merge commit is muted', () => {
    const state = makeState([]);
    state.selectedHash = 'h1';
    state.compareHash = 'h2';
    state.checkedHashes = new Set(['h1']);
    const a = draw(state, row('h1', { parents: ['p', 'q'] }), { findMark: 'current', flash: true });
    expect(a.container.querySelector('.gg-row')?.className).toBe('gg-row gg-muted gg-row-selected gg-row-checked gg-find-match gg-find-current gg-flash');
    expect(firstOf(a.container, '.gg-select-box', HTMLInputElement).checked).toBe(true);
    const b = draw(state, row('h2'), { findMark: 'match', checked: false, drawnChecked: true });
    expect(b.container.querySelector('.gg-row')?.className).toBe('gg-row gg-row-selected gg-find-match');
    expect(firstOf(b.container, '.gg-select-box', HTMLInputElement).checked).toBe(false);
    expect(firstOf(b.container, '.gg-select-box', HTMLInputElement).defaultChecked).toBe(true);
  });

  test('a row of a History of several repositories reads the issue links of its own repository', () => {
    const state = makeState([]);
    state.repoConfig = { issueLinking: { regex: '#(\\d+)', url: 'https://tracker.example/$1' } };
    const { container } = draw(state, row('h1', { subject: 'fix #12 <b>' }));
    expect(container.querySelector('.gg-subject a')?.getAttribute('href')).toBe('https://tracker.example/12');
    expect(container.querySelector('.gg-subject')?.innerHTML).toContain('&lt;b&gt;');
  });
});

describe('the ref pills of a commit', () => {
  const pills = (commit: GgRow, opts = {}, hover: Parameters<typeof GitGraphRefPills>[0]['hover'] = null) => render(<GitGraphRefPills commit={commit} opts={opts} hover={hover} tooltip="tip" />).container;

  test('a local branch with the remote branch of its name beside it, the other remotes, then the tags', () => {
    const c = pills(
      row('h', {
        isHead: true,
        refs: {
          heads: [{ name: 'main' }, { name: '' }, 'dev'],
          remotes: [
            { remote: 'origin', name: 'main' },
            { remote: 'up', name: 'main' },
            { remote: 'origin', name: 'other' },
          ],
          tags: [{ name: 'v1' }, 'v2', { name: '' }],
        },
      }),
      { headBranchName: 'main' },
    );
    expect([...c.querySelectorAll('.gg-pill')].map((p) => p.textContent)).toEqual(['main', 'origin', 'dev', 'up/main', 'origin/other', 'v1', 'v2']);
    expect(c.querySelector('.gg-pill-head')?.getAttribute('data-gg-ref-name')).toBe('main');
    expect(c.querySelectorAll('.gg-pill-head')).toHaveLength(1);
    expect(c.querySelector('.gg-pill-combined')?.getAttribute('data-gg-ref-type')).toBe('remote');
  });

  test('without combining, local and remote stay apart; any head branch counts as HEAD without a name; no refs is no pills', () => {
    const refs = { heads: [{ name: 'main' }], remotes: [{ remote: 'origin', name: 'main' }], tags: [] };
    const c = pills(row('h', { isHead: true, refs }), { combineLocalAndRemote: false });
    expect([...c.querySelectorAll('.gg-pill')].map((p) => p.textContent)).toEqual(['main', 'origin/main']);
    expect(c.querySelector('.gg-pill-local')?.className).toContain('gg-pill-head');
    expect(pills(row('h', { isHead: false, refs: { heads: [{ name: 'x' }] } }), { headBranchName: 'y' }).querySelector('.gg-pill-head')).toBeNull();
    expect(pills(row('h', { isHead: true, refs: { heads: [{ name: 'x' }] } }), { headBranchName: 'y' }).querySelector('.gg-pill-head')).toBeNull();
    expect(pills(row('h')).querySelectorAll('.gg-pill')).toHaveLength(0);
    expect(pills(row('h', { refs: { heads: [] } })).querySelectorAll('.gg-pill')).toHaveLength(0);
  });

  test('a hover gives a pill the tooltip of the row', () => {
    const entered: string[] = [];
    const hover = {
      hovered: (key: string) => key === 'pill:1',
      enter: (key: string) => {
        entered.push(key);
      },
    };
    const refs = { heads: [{ name: 'main' }], remotes: [{ remote: 'origin', name: 'main' }], tags: ['v1'] };
    const c = pills(row('h', { refs }), {}, hover);
    const els = [...c.querySelectorAll<HTMLElement>('.gg-pill')];
    expect(els.map((p) => p.title)).toEqual(['main', 'tip', 'v1']);
    els.forEach((p) => fireEvent.mouseEnter(p));
    expect(entered).toEqual(['pill:0', 'pill:1', 'pill:2']);
    const remoteOnly = pills(row('h', { refs: { remotes: [{ remote: 'o', name: 'n' }] } }), {}, hover);
    fireEvent.mouseEnter(firstMatch(remoteOnly, '.gg-pill'));
    expect(entered.at(-1)).toBe('pill:0');
  });
});
