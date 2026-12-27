// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The small shared parts the Overview is made with: the paths of files, the drafts of the field for a todo, the list of
// the sessions a figure opens (shared/src/overview/{paths,drafts,list-view,added-files}.ts), and what it shares with
// the Factory, Plan, Activity and Node Knowledge tabs.
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { baseName, placeOfFile } = require('../shared/src/overview/paths');
const { createDrafts } = require('../shared/src/overview/drafts');
const { listPatch } = require('../shared/src/overview/list-view');
const added = require('../shared/src/overview/added-files');
const { NEXT_STEPS } = require('../shared/src/session-next-step');
const { programTrouble } = require('../shared/src/knowledge-program');
const { active, archived, hasActive } = require('../shared/src/plan-entries');
const { REVIEW_PROMPT, REVIEW_QUESTION } = require('../shared/src/activity-text');

test('the last part of a path, of this computer or of Windows', () => {
  assert.deepEqual(['/w/shop', '/w/shop/', 'C:\\work\\shop', 'shop', '/'].map(baseName), ['shop', 'shop', 'shop', 'shop', '/']);
});

test('a file is in the innermost folder that holds it, and from elsewhere it is in none', () => {
  const folders = ['/w/shop', '/w/shop/api', '/w/shop-old', 'C:\\work'];
  assert.deepEqual(placeOfFile(folders, '/w/shop/api/src/a.ts'), { root: '/w/shop/api', path: 'src/a.ts' });
  assert.deepEqual(placeOfFile(folders, '/w/shop/readme.md'), { root: '/w/shop', path: 'readme.md' });
  assert.deepEqual(placeOfFile(folders, '/w/shop-old/a.ts'), { root: '/w/shop-old', path: 'a.ts' });
  assert.deepEqual(placeOfFile(folders, 'C:\\work\\a.ts'), { root: 'C:\\work', path: 'a.ts' });
  assert.deepEqual(placeOfFile(folders, 'src/a.ts'), { root: undefined, path: 'src/a.ts' });
  for (const path of ['/w/shopping/a.ts', '/etc/hosts', 'D:\\a.ts', '\\\\server\\a.ts']) assert.equal(placeOfFile(folders, path), null, path);
});

test('what is written in the field for a todo outlives the field, and what is written while one is sent stays', () => {
  const drafts = createDrafts();
  let told = 0;
  const stop = drafts.subscribe(() => {
    told++;
  });
  assert.equal(drafts.read('shop todos'), '');
  drafts.write('shop todos', 'Buy milk');
  drafts.write('api todos', 'Other');
  assert.deepEqual([drafts.read('shop todos'), drafts.read('api todos')], ['Buy milk', 'Other']);
  drafts.write('shop todos', 'Buy milk and bread');
  drafts.sent('shop todos', 'Buy milk');
  assert.equal(drafts.read('shop todos'), 'and bread');
  drafts.sent('shop todos', 'something else');
  assert.equal(drafts.read('shop todos'), 'and bread');
  drafts.sent('shop todos', 'and bread');
  assert.equal(drafts.read('shop todos'), '');
  assert.equal(told, 5);
  stop();
  drafts.write('shop todos', 'x');
  assert.equal(told, 5);
});

test('a figure of the sessions opens their list with nothing that hides what it counted', () => {
  const steps = NEXT_STEPS.map(([key]) => key);
  const one = listPatch({ op: 'open-sessions', step: 'attention' }, ['a-track', steps[0], 'other']);
  assert.ok(steps.includes('attention'));
  assert.deepEqual(one.group, { by: 'next', collapsed: ['a-track', 'other', ...steps.filter((key) => key !== 'attention')] });
  assert.equal('includeClosed' in one, false);
  const all = listPatch({ op: 'open-sessions', withClosed: true }, ['a-track', ...steps]);
  assert.deepEqual([all.group, all.includeClosed], [{ collapsed: ['a-track'] }, true]);
  assert.deepEqual(all.filters, one.filters);
});

test('the place for new files says what it does, in the singular and in the plural', () => {
  assert.deepEqual([added.dropText(0), added.dropText(3)], ['Drop a file here', 'Drop files here']);
  assert.deepEqual([added.addingText(1), added.addingText(2)], ['Adding 1 file…', 'Adding 2 files…']);
  assert.equal(added.COPIED_TEXT, `Copied into ${added.ADDED_FILES_DIR}/`);
});

test('without the program of the code graphs, or with one too old, it is said what is needed', () => {
  assert.equal(programTrouble({ found: { path: '/x', version: '0.9.0', ok: true }, minimum: '0.8.0' }), null);
  assert.deepEqual(programTrouble({ found: { path: '/opt/cbm', version: '0.5.0', ok: false }, minimum: '0.8.0' }), {
    title: 'codebase-memory-mcp 0.5.0 is too old',
    text: 'This tab needs 0.8.0 or later. The one found is at /opt/cbm.',
  });
  for (const found of [null, undefined]) assert.equal(programTrouble({ found, minimum: '0.8.0' }).title, 'Node Knowledge needs codebase-memory-mcp');
});

test('the archive of a plan: what is in it, the last archived first, and what can still be ticked', () => {
  const entries = [{ id: 'a' }, { id: 'b', archivedAt: '2026-12-01T10:00:00Z' }, { id: 'c', archivedAt: null }, { id: 'd', archivedAt: '2026-12-05T10:00:00Z' }, { id: 'e', archivedAt: '2026-12-01T10:00:00Z' }];
  const ids = (list) => list.map(({ id }) => id).join('');
  assert.deepEqual([ids(active(entries)), ids(archived(entries))], ['ac', 'deb']);
  assert.deepEqual([active(undefined), archived(undefined)], [[], []]);
  const phases = [
    { id: 'p', items: [{ id: 'i' }] },
    { id: 'q', archivedAt: '2026-12-01T10:00:00Z', items: [{ id: 'j' }] },
  ];
  const plan = { plan: { phases }, todos: entries };
  assert.deepEqual(
    ['p', 'i', 'q', 'j', 'a', 'b', 'z'].map((id) => hasActive(plan, id)),
    [true, true, false, false, true, false, false],
  );
  assert.equal(hasActive({}, 'a'), false);
});

test('a review of the sessions asks first, and says what it starts and that it changes no file', () => {
  assert.equal(REVIEW_PROMPT, '/review-sessions');
  assert.equal(REVIEW_QUESTION.title, 'Review the sessions?');
  assert.match(REVIEW_QUESTION.message, /starts a session.*It changes no file\.$/);
});
