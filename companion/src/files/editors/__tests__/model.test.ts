// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it } from '@jest/globals';

import { activate, activeTab, asOne, closeTabs, closeUnder, closing, NO_EDITORS, openTab, openToSide, readEditors, renamed, tabId, type Editors } from '../model';

const at = (path: string, line?: number) => ({ root: '/shop', path, ...(line ? { line } : {}) });
const id = (path: string) => tabId(at(path));
const open = (...paths: string[]): Editors => paths.reduce((now, path) => openTab(now, at(path)), NO_EDITORS);
const shown = ({ groups, front }: Editors) => ({ groups: groups.map(({ tabs, active }) => tabs.map((tab) => (tabId(tab) === active ? `[${tab.path}]` : tab.path)).join(' ')), front });

describe('the files open in a project', () => {
  it('each have a tab, and one open already comes to the front', () => {
    expect(shown(open('a', 'b', 'c'))).toEqual({ groups: ['a b [c]'], front: 0 });
    const again = openTab(open('a', 'b'), at('a', 12));
    expect(shown(again)).toEqual({ groups: ['[a] b'], front: 0 });
    expect(activeTab(again)).toEqual(at('a', 12));
    expect(activeTab(NO_EDITORS)).toBeNull();
    const many = open(...Array.from({ length: 31 }, (_, i) => `f${i}`));
    expect(many.groups[0]!.tabs).toHaveLength(30);
    expect(many.groups[0]!.tabs[0]!.path).toBe('f1');
  });

  it('open at the side, and a side with no file goes', () => {
    const two = openToSide(open('a', 'b'), at('b'));
    expect(shown(two)).toEqual({ groups: ['a [b]', '[b]'], front: 1 });
    // The side in front is where the next one opens; the side of the second group is the first.
    expect(shown(openTab(two, at('c')))).toEqual({ groups: ['a [b]', 'b [c]'], front: 1 });
    expect(shown(openToSide(two, at('d'), 1))).toEqual({ groups: ['a b [d]', '[b]'], front: 0 });
    expect(shown(activate(two, 0, id('a')))).toEqual({ groups: ['[a] b', '[b]'], front: 0 });
    expect(shown(closeTabs(two, 1, closing.this(id('b'))))).toEqual({ groups: ['a [b]'], front: 0 });
    expect(shown(asOne(openTab(two, at('c'))))).toEqual({ groups: ['a b [c]'], front: 0 });
  });

  it('close one by one or together, and the next one shows', () => {
    const four = activate(open('a', 'b', 'c', 'd'), 0, id('b'));
    expect(shown(closeTabs(four, 0, closing.this(id('b'))))).toEqual({ groups: ['a [c] d'], front: 0 });
    expect(shown(closeTabs(four, 0, closing.this(id('a'))))).toEqual({ groups: ['[b] c d'], front: 0 });
    expect(shown(closeTabs(four, 0, closing.others(id('b'))))).toEqual({ groups: ['[b]'], front: 0 });
    expect(shown(closeTabs(four, 0, closing.right(id('b'), four.groups[0]!)))).toEqual({ groups: ['a [b]'], front: 0 });
    expect(closeTabs(four, 0, closing.all())).toEqual(NO_EDITORS);
    expect(shown(closeTabs(open('a', 'b'), 0, closing.this(id('b'))))).toEqual({ groups: ['[a]'], front: 0 });
    expect(closeTabs(four, 5, closing.all())).toBe(four);
  });

  it('follow a folder that is renamed, and go with one that is deleted', () => {
    const two = openToSide(open('src/a', 'srcs', 'b'), at('src/a'));
    expect(shown(renamed(two, '/shop', 'src', 'lib'))).toEqual({ groups: ['lib/a srcs [b]', '[lib/a]'], front: 1 });
    expect(shown(renamed(two, '/other', 'src', 'lib'))).toEqual(shown(two));
    expect(shown(closeUnder(two, '/shop', 'src'))).toEqual({ groups: ['srcs [b]'], front: 0 });
  });

  it('are there again in the next run, but for what cannot be', () => {
    const two = openToSide(open('a', 'b'), at('b'));
    expect(readEditors(JSON.parse(JSON.stringify(two)), ['/shop'])).toEqual(two);
    expect(readEditors(two, ['/elsewhere'])).toEqual(NO_EDITORS);
    for (const saved of [null, 'x', { groups: 'x' }, { groups: [null, { tabs: [null, { root: '/shop' }, { root: '/shop', path: '' }] }] }]) expect(readEditors(saved, ['/shop'])).toEqual(NO_EDITORS);
    expect(shown(readEditors({ groups: [{ tabs: [at('a'), at('b')], active: 'gone' }], front: 1 }, ['/shop']))).toEqual({ groups: ['a [b]'], front: 0 });
  });
});
