// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { planLineText } = require(srcPaths.file('remote-plan'));

const data = {
  plan: {
    phases: [
      {
        title: 'Phase 1: Setup',
        line: 2,
        items: [
          { line: 3, text: 'Repo' },
          { line: 4, text: 'CI' },
        ],
      },
      { title: 'Ship it', line: 7, items: [], single: true },
    ],
  },
  todos: [{ line: 2, text: 'Write docs' }],
};

test('the text at a line of the plan or the todos, or null', () => {
  assert.equal(planLineText(data, 'plan', 2), 'Phase 1: Setup');
  assert.equal(planLineText(data, 'plan', 4), 'CI');
  assert.equal(planLineText(data, 'plan', 7), 'Ship it');
  assert.equal(planLineText(data, 'todos', 2), 'Write docs');
  assert.equal(planLineText(data, 'todos', 3), null);
  assert.equal(planLineText(data, 'plan', 5), null);
});

const os = require('os');
const path = require('path');
const { withPlanFiles } = require(srcPaths.file('remote-plan'));

test("withPlanFiles answers for a plan file of a folder the phone may reach, and leaves every other path to the phone's files", async () => {
  const root = path.join(os.homedir(), 'Axiboard', 'demo');
  const seen = [];
  const files = {
    'read-project-file': (_c, p, r) => {
      seen.push(['read', p, r]);
      return { ok: true, content: 'disk' };
    },
    'read-project-file-chunk': (_c, p, r, o) => {
      seen.push(['chunk', p, r, o]);
      return { ok: true };
    },
    'save-project-file': (_c, p, r) => {
      seen.push(['save', p, r]);
      return { ok: true };
    },
    'locate-file': (_c, f, cwd) => {
      seen.push(['locate', f, cwd]);
      return { ok: false, error: 'not found' };
    },
  };
  const projects = {
    planFileAt: (filePath) => (path.dirname(filePath) === root && ['plan.md', 'plan-tracker.md', 'todos.md'].includes(path.basename(filePath)) ? { projectId: 'p1', name: path.basename(filePath) } : null),
    readPlanFile: (_id, name) => ({ ok: true, content: `db ${name}`, version: 'v', modified: 5, readOnly: name !== 'plan.md' }),
    savePlanFile: (_id, name, content) => ({ ok: true, version: `${name}:${content}` }),
  };
  let roots = [root];
  const methods = withPlanFiles(files, { projects, roots: () => roots });

  assert.deepEqual(methods['read-project-file'](null, root, 'plan.md'), { ok: true, previewType: 'text', content: 'db plan.md', version: 'v', readOnly: false });
  assert.deepEqual(methods['read-project-file'](null, `${root}/`, 'sub/../todos.md').content, 'db todos.md');
  assert.deepEqual(methods['save-project-file'](null, root, 'plan.md', 'text', 'v'), { ok: true, version: 'plan.md:text' });
  assert.deepEqual(methods['read-project-file-chunk'](null, root, 'plan.md', 3), { ok: true, size: 10, modified: 5, base64: Buffer.from('plan.md').toString('base64') });
  assert.deepEqual(methods['locate-file'](null, '~/Axiboard/demo/plan-tracker.md'), { ok: true, root, relativePath: 'plan-tracker.md', type: 'file' });
  assert.deepEqual(methods['locate-file'](null, 'todos.md', root), { ok: true, root, relativePath: 'todos.md', type: 'file' });
  assert.deepEqual(seen, []);

  // Another file, a relative path without a folder, a folder the phone may not reach: the phone's files.
  methods['read-project-file'](null, root, 'notes.md');
  methods['locate-file'](null, 'plan.md');
  roots = [];
  methods['read-project-file'](null, root, 'plan.md');
  methods['save-project-file'](null, root, 'plan.md', 'x');
  methods['locate-file'](null, path.join(root, 'plan.md'));
  assert.deepEqual(
    seen.map((s) => s[0]),
    ['read', 'locate', 'read', 'save', 'locate'],
  );
});
