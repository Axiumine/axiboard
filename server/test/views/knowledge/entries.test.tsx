// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The ways in and out of Node Knowledge: the symbols of a file from Files, and the search of the ignored files it hands
// to Files.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { VIEWS as FILES } from '../../../src/views/files/index';
import { askedForm, ignoredFocus, searchIgnored } from '../../../src/views/search/asked';
import { VIEWS as SEARCH } from '../../../src/views/search/index';
import { createFakeLink } from '../../support/fake-link';
import { renderView } from '../../support/render-view';
import { file, folder, PROJECT, TREE } from '../fixtures';
import { pause } from '../screen';
import { viewOf } from './screen';

test('a file of the explorer opens its symbols in Node Knowledge; a folder does not', async () => {
  const link = createFakeLink({ 'get-project-tree': { projects: [PROJECT] }, 'list-project-directory': { ok: true, entries: [folder('src'), file('a.ts')] } });
  const screen = await renderView(viewOf(FILES, 'files.tree'), { projectId: 'p1' }, link);
  await screen.frame();
  await screen.press('y');
  assert.equal(screen.place().viewId, 'files.tree');
  await screen.press('down', 'y');
  assert.deepEqual(screen.place(), { viewId: 'knowledge.graph', target: { projectId: 'p1', folder: PROJECT.root, focusOn: { tab: 'search', files: 'a.ts' } } });
  await screen.destroy();
});

test('what the search starts with, as it was asked', () => {
  assert.deepEqual(askedForm(undefined), { query: '' });
  assert.deepEqual(askedForm({ query: 'x' }), { query: 'x' });
  assert.deepEqual(askedForm({ ignored: '1' }), { query: '', isRegex: false, include: '', includeIgnored: true });
  const focus = ignoredFocus({ query: 'q', isRegex: true, include: '*.env' });
  assert.deepEqual(focus, { ignored: '1', query: 'q', include: '*.env', regex: '1' });
  assert.deepEqual(askedForm(focus), { query: 'q', isRegex: true, include: '*.env', includeIgnored: true });
  assert.equal(ignoredFocus({ query: 'q', isRegex: false, include: '' }).regex, '');
});

const match = { line: 2, column: 0, length: 3, text: 'KEY', before: '', after: '=1' };

test('the ignored files are searched by the computer; off again, as a phone searches', async () => {
  const link = createFakeLink({ 'get-project-tree': TREE }, { computer: { 'search-project-files': { ok: true, files: [{ path: '.env', matches: [match] }] } } });
  const screen = await renderView(viewOf(SEARCH, 'search.text'), { projectId: 'p1', focusOn: ignoredFocus({ query: 'KEY', isRegex: false, include: '' }) }, link, { width: 120 });
  await pause(screen);
  assert.match(await screen.frame(), /\[ignored\]/);
  assert.match(await screen.frame(), /1 result in 1 file/);
  assert.match(JSON.stringify(link.callsOf('search-project-files')[0]), /"query":"KEY".*"includeIgnored":true/);
  await screen.press('alt+i');
  await pause(screen);
  assert.doesNotMatch(JSON.stringify(link.callsOf('search-project-files').at(-1)), /includeIgnored/);
  await screen.destroy();
});

test('an ignored search that fails says why', async () => {
  const answering = (answer: unknown) => createFakeLink({}, { computer: { 'search-project-files': answer } });
  await assert.rejects(searchIgnored(answering(null), '/w', {}), /That did not work/);
  await assert.rejects(searchIgnored(answering({ error: 'bad pattern' }), '/w', {}), /bad pattern/);
  assert.deepEqual(await searchIgnored(answering({ ok: true }), '/w', {}), { ok: true, files: [], limitHit: false });
  assert.deepEqual(await searchIgnored(answering({ files: [], limitHit: true }), '/w', {}), { ok: true, files: [], limitHit: true });
});
