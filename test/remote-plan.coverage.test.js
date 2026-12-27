// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The paths of src/main/remote-plan.ts that its other tests leave out: no data for a line, a plan file that cannot be
// read, an offset that is not one, and paths that are not text or not absolute.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');

const { planLineText, withPlanFiles } = require(srcPaths.file('remote-plan'));

test('with no data, no todos, no plan or no phases a line has no text', () => {
  for (const data of [null, undefined, {}, { todos: null }, { plan: null }, { plan: { phases: null } }]) {
    assert.equal(planLineText(data, 'todos', 1), null);
    assert.equal(planLineText(data, 'plan', 1), null);
  }
});

const ROOT = path.resolve('/work/demo');

/** The phone's file methods over a recorded set of disk methods, and a project whose plan file `fails` or reads. */
function build({ fails = false } = {}) {
  const seen = [];
  const record =
    (name) =>
    (...args) => {
      seen.push([name, ...args.slice(1)]);
      return { ok: true, from: 'disk' };
    };
  const files = {
    'read-project-file': record('read'),
    'read-project-file-chunk': record('chunk'),
    'save-project-file': record('save'),
    'locate-file': record('locate'),
  };
  const projects = {
    planFileAt: (filePath) => (path.dirname(filePath) === ROOT && path.basename(filePath) === 'plan.md' ? { projectId: 'p1', name: 'plan.md' } : null),
    readPlanFile: () => (fails ? { ok: false, error: 'The plan is gone' } : { ok: true, content: 'plan', version: 'v', modified: 7, readOnly: false }),
    savePlanFile: () => ({ ok: true, version: 'v2' }),
  };
  return { methods: withPlanFiles(files, { projects, roots: () => [ROOT] }), seen };
}

test('a plan file that cannot be read says so, to the file and to its chunks', () => {
  const { methods } = build({ fails: true });
  assert.deepEqual(methods['read-project-file'](null, ROOT, 'plan.md'), { ok: false, error: 'The plan is gone' });
  assert.deepEqual(methods['read-project-file-chunk'](null, ROOT, 'plan.md', 0), { ok: false, error: 'The plan is gone' });
});

test('a chunk is read from the start by default, and from an offset that is not one there is none', () => {
  const { methods } = build();
  const whole = methods['read-project-file-chunk'](null, ROOT, 'plan.md');
  assert.deepEqual(whole, { ok: true, size: 4, modified: 7, base64: Buffer.from('plan').toString('base64') });
  for (const offset of [-1, 1.5, 5]) {
    assert.deepEqual(methods['read-project-file-chunk'](null, ROOT, 'plan.md', offset), { ok: false, error: 'The file changed on the computer' });
  }
});

test("a file that is not a plan file, or whose folder is not a path, is left to the phone's files", () => {
  const { methods, seen } = build();
  methods['read-project-file-chunk'](null, ROOT, 'notes.md');
  methods['read-project-file'](null, 5, 'plan.md');
  methods['read-project-file'](null, ROOT, 5);
  methods['read-project-file'](null, 'relative/folder', 'plan.md');
  assert.deepEqual(seen, [
    ['chunk', ROOT, 'notes.md', 0],
    ['read', 5, 'plan.md'],
    ['read', ROOT, 5],
    ['read', 'relative/folder', 'plan.md'],
  ]);
});

test("a path to locate that is not text is left to the phone's files", () => {
  const { methods, seen } = build();
  methods['locate-file'](null, 5, ROOT);
  assert.deepEqual(seen, [['locate', 5, ROOT]]);
});
