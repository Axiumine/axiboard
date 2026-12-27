// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Sessions tab's list as a live React tree (views/sidebar/sessions/): what other scripts do to its
// elements by hand between renders, which the goldens (testing/golden/r21/sessions-scenarios.js) do not
// drive. Each test loads the same jsdom page (testing/golden/r21/sessions-page.js).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const golden = require('../testing/golden');
const { loadSessionsPage, makeFolder, makeSession, iso } = require('../testing/golden/r21/sessions-page');

const skip = golden.missingDeps(['jsdom']) || false;
const FOLDER = '/Users/demo/code/alpha';
const HEADER = '#ph-project-_Users_demo_code_alpha';

async function page(opts = {}) {
  const loaded = await loadSessionsPage(golden, {
    folders: [makeFolder(FOLDER, [makeSession('a1', { projectPath: FOLDER, modified: iso(5) }), makeSession('a2', { projectPath: FOLDER, modified: iso(9) })])],
    ...opts,
  });
  await loaded.run('renderProjects(cachedProjects, true)');
  return loaded;
}

test('a collapse leaves the classes other scripts set on a row since the last render', { skip }, async () => {
  const p = await page();
  const row = p.doc.getElementById('si-a1');
  // app.js marks a row by hand when a session needs the user.
  row.classList.add('needs-attention');
  await p.env.click(HEADER);
  assert.ok(p.doc.querySelector(HEADER).classList.contains('collapsed'));
  assert.ok(row.classList.contains('needs-attention'), 'the header toggle does not draw the rows again from old data');
  // The next render gives the row the classes of its data, as morphdom did.
  await p.refresh();
  assert.ok(!p.doc.getElementById('si-a1').classList.contains('needs-attention'));
  p.env.close();
});

test('a header another script opened by hand collapses on the next click', { skip }, async () => {
  const p = await page({ folders: [makeFolder(FOLDER, [makeSession('old', { projectPath: FOLDER, modified: iso(40 * 24 * 60) })])] });
  const header = p.doc.querySelector(HEADER);
  assert.ok(header.classList.contains('collapsed'), 'a stale folder starts collapsed');
  // revealActiveSessionInSidebar opens it by hand.
  header.classList.remove('collapsed');
  await p.env.click(HEADER);
  assert.ok(p.doc.querySelector(HEADER).classList.contains('collapsed'), 'the click toggles what is on screen');
  p.env.close();
});

test('the order and the shown sessions are kept where app.js reads them', { skip }, async () => {
  const p = await page({ search: ['a1'] });
  await p.refresh();
  assert.deepEqual(JSON.parse(JSON.stringify(p.w.eval('sortedOrder'))), [{ projectPath: FOLDER, itemIds: ['si-a1'] }]);
  assert.deepEqual(
    Array.from(p.w.eval('sidebarSearchShown'), (s) => s.sessionId),
    ['a1'],
  );
  p.env.close();
});
