// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

import type { MapNode } from '@axiboard/shared/session-map/types';
import { hasWindow, openInWindow, placeOfFile } from '../place';

// Where a file of the map is among the projects, and the window each card opens.

const mockOpen = jest.fn<(spec: unknown, name?: string) => boolean>(() => true);
const mockSession = jest.fn<(id: string) => void>();
jest.mock('@/windows/open', () => ({ openWindow: (spec: unknown, name?: string) => mockOpen(spec, name) }));
jest.mock('@/windows/session-windows', () => ({ openSessionWindow: (id: string) => mockSession(id) }));
jest.mock('@/files/model', () => ({ filesRoots: ({ root }: { root: string }) => [{ path: root }] }));
jest.mock('@/files/open-listed', () => ({
  listedFileHref: async (path: string) => {
    const at = path.lastIndexOf('/');
    return { params: path.startsWith('/out') ? { listed: path } : { root: path.slice(0, at), path: path.slice(at + 1) } };
  },
}));
jest.mock('../open', () => ({
  isFile: ({ kind, thing }: { kind: string; thing?: { kind: string } }) => kind === 'thing' && thing?.kind === 'file',
  isPage: ({ kind, thing }: { kind: string; thing?: { kind: string } }) => kind === 'thing' && thing?.kind === 'page',
}));

const PROJECTS = [{ id: 'p1', name: 'Shop', root: '/shop' }] as never;
const owner = (id: string | null) => ({ id: 's1', project: { id, name: 'Shop' } });
const node = (over: object) => ({ kind: 'session', id: 's1', owner: owner('p1'), ...over }) as unknown as MapNode;
const file = (place: string) => node({ kind: 'thing', thing: { kind: 'file', place } });

beforeEach(() => void jest.clearAllMocks());

it('finds the project of a file, when one has its folder', async () => {
  expect(await placeOfFile('/shop/cart.ts', PROJECTS)).toEqual({ file: { root: '/shop', path: 'cart.ts' }, project: PROJECTS[0] });
  expect(await placeOfFile('/other/cart.ts', PROJECTS)).toEqual({ file: { root: '/other', path: 'cart.ts' }, project: null });
  expect(await placeOfFile('/out/cart.ts', PROJECTS)).toEqual({ listed: '/out/cart.ts' });
});

describe('the window of a card', () => {
  it.each([
    ['a session', node({}), { kind: 'project', projectId: 'p1', tab: 'session', session: 's1' }, 'Shop'],
    ['a question, on the session that asked', node({ kind: 'question' }), { kind: 'project', projectId: 'p1', tab: 'session', session: 's1' }, 'Shop'],
    ['a file of a project', file('/shop/cart.ts'), { kind: 'project', projectId: 'p1', tab: 'files', file: { root: '/shop', path: 'cart.ts' } }, 'Shop'],
    ['a file of no project', file('/other/cart.ts'), { kind: 'file', params: { root: '/other', path: 'cart.ts' } }, undefined],
    ['a file only the computer lists', file('/out/cart.ts'), { kind: 'file', params: { listed: '/out/cart.ts' } }, undefined],
  ])('of %s', async (_what, card, spec, name) => {
    await openInWindow(card, PROJECTS);
    expect(mockOpen.mock.calls).toEqual([[spec, name]]);
  });

  it('of a session of no project is its own', async () => {
    await openInWindow(node({ owner: owner(null) }), PROJECTS);
    expect([mockSession.mock.calls, mockOpen.mock.calls]).toEqual([[['s1']], []]);
  });

  it('is not there for a page, which only the computer serves', () => {
    expect([hasWindow(node({})), hasWindow(file('/a')), hasWindow(node({ kind: 'thing', thing: { kind: 'page' } }))]).toEqual([true, true, false]);
  });
});
