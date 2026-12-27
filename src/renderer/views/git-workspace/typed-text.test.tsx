// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Whether a view of GitHub or of GitLab holds something the user is writing (typed-text.ts).
// Run: npx vitest run src/renderer/views/git-workspace/typed-text.test.tsx
import { describe, expect, test } from 'vitest';
import { isWritingIn, isWritingPull } from './typed-text';

type Pages = NonNullable<Parameters<typeof isWritingIn>[0]>;
type Detail = Pages['details'] extends ReadonlyMap<number, infer D> ? D : never;
const EMPTY: Pages = { view: { kind: 'list' }, details: new Map(), draft: null };
const pages = (part: Partial<Pages>): Pages => ({ ...EMPTY, ...part });
const details = (number: number, part: Partial<Detail>): Pages['details'] => new Map([[number, { editing: null, drafts: new Map(), ...part }]]);

describe('the issues and the merge requests', () => {
  test.each<[string, boolean, Pages | null]>([
    ['never opened', false, null],
    ['a list, with nothing written', false, EMPTY],
    ['a new one with a title', true, pages({ view: { kind: 'new' }, draft: { title: 'A title' } })],
    ['a new issue with a text', true, pages({ view: { kind: 'new' }, draft: { title: '', body: 'text' } })],
    ['a new merge request with a description', true, pages({ view: { kind: 'new' }, draft: { title: '', description: 'text' } })],
    ['a new one with only spaces', false, pages({ view: { kind: 'new' }, draft: { title: '  ', body: '\n' } })],
    ['a new one that is still being prepared', false, pages({ view: { kind: 'new' } })],
    ['a new one that was left', false, pages({ draft: { title: 'A title' } })],
    ['an issue in sight whose text is being edited', true, pages({ view: { kind: 'issue', number: 7 }, details: details(7, { editing: 'body' }) })],
    ['a merge request in sight whose title is being edited', true, pages({ view: { kind: 'mr', iid: 7 }, details: details(7, { editing: 'title' }) })],
    ['one that was left while it was edited', false, pages({ view: { kind: 'issue', number: 8 }, details: details(7, { editing: 'body' }) })],
    ['a comment that is not sent, in sight or not', true, pages({ details: details(7, { drafts: new Map([['comment', 'half a']]) }) })],
    ['a comment that was sent', false, pages({ view: { kind: 'issue', number: 7 }, details: details(7, { drafts: new Map([['comment', '']]) }) })],
  ])('%s: %s', (_name, isWriting, state) => {
    expect(isWritingIn(state)).toBe(isWriting);
  });
});

test.each<[string, boolean, Parameters<typeof isWritingPull>[0]]>([
  ['nothing written', false, { drafts: new Map(), titleEdit: null }],
  ['a title being edited', true, { drafts: new Map(), titleEdit: { number: 7 } }],
  ['a comment that is not sent', true, { drafts: new Map([['7', 'half a']]), titleEdit: null }],
  ['only spaces', false, { drafts: new Map([['7', ' ']]), titleEdit: null }],
])('the pull requests, %s: %s', (_name, isWriting, state) => {
  expect(isWritingPull(state)).toBe(isWriting);
});
