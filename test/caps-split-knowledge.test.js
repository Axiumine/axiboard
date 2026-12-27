// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sweep of the Node Knowledge graphs goes on when a step of it fails: a folder that cannot be forgotten, a graph of
// the app's own folder that CBM does not delete.
const test = require('node:test');
const assert = require('node:assert/strict');
const { knowledge, setup, listed } = require('../testing/knowledge-rig');

function warnings() {
  const warned = [];
  return { warned, log: { warn: (...args) => warned.push(args), info() {}, error() {} } };
}

test('a folder that cannot be forgotten is said in the log, and the sweep goes on', async () => {
  const { warned, log } = warnings();
  const { db } = setup({ handlers: { delete_project: () => ({ ok: true }) }, over: { log } });
  db.setSetting('knowledge:p1', { names: { '/work/removed-by-the-test': 'removed' } });
  const save = db.setSetting;
  db.setSetting = (key, value) => {
    if (key === 'knowledge:p1') throw new Error('database is locked');
    save(key, value);
  };
  assert.deepEqual(await knowledge.sweepOrphans(), { ok: true, deleted: 0 });
  assert.deepEqual(warned, [['[knowledge] sweep', '/work/removed-by-the-test', 'database is locked']]);
});

test("a graph of the app's own folder that CBM does not delete is left for another sweep", async () => {
  const { warned, log } = warnings();
  const { db } = setup({
    handlers: {
      list_projects: listed({ name: 'app-cbm', root_path: '/data/cbm' }),
      delete_project: () => {
        throw new Error('busy');
      },
    },
    over: { log, cbmDir: '/data/cbm' },
  });
  assert.deepEqual(await knowledge.sweepOrphans(), { ok: true, deleted: 0 });
  assert.deepEqual(warned, [["[knowledge] sweep of the app's graphs", 'busy']]);
  assert.equal(db.getSetting('knowledge-app-graphs-swept'), null);
});

test("a part of the context handed as nothing takes the module's own", () => {
  setup({ over: { emit: null } });
  const { deps } = require(require('../testing/paths').file('knowledge-state'));
  assert.equal(typeof deps.emit, 'function');
});

test('an option of the CBM client handed as undefined takes its default', () => {
  const { createSession } = require(require('../testing/paths').file('cbm-client-session'));
  const { settings } = createSession({ locate: () => null, callTimeoutMs: undefined });
  assert.equal(settings.callTimeoutMs, 60_000);
});
