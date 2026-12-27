// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { installProjectFlows } = require('../testing/project-flows-vm');
// The session menu (views/projects/menus-items.ts) and the renderer's table of CLIs (ui/utils.ts) it reads.
const { installProjectList } = require('../testing/project-list-vm');

/** Load the session menu and the rename flow against stubs. `answer` is what the dialog resolves. */
function load({ answer = null } = {}) {
  const calls = { prompts: [], renamed: [], loaded: 0 };
  const context = vm.createContext({
    window: {
      api: {
        renameSession: async (id, name) => {
          calls.renamed.push({ id, name });
          return { name };
        },
        writeClipboard: () => {},
      },
    },
    sessionMoveItems: () => [],
    isSessionRunning: () => false,
    isDismissibleSession: () => false,
    projectForSession: () => null,
    showPromptDialog: async (opts) => {
      calls.prompts.push({ ...opts });
      return answer;
    },
    loadProjects: () => {
      calls.loaded++;
    },
    starIconSvg: () => '',
    toggleSessionStar: (s) => {
      calls.starred = (calls.starred || []).concat(s.sessionId);
    },
  });
  installProjectList(context);
  installProjectFlows(context);
  return { context, calls };
}

const session = (extra = {}) => ({ sessionId: 's1', summary: 'Fix the login page', aiTitle: null, name: null, ...extra });

test('every project session menu offers Rename, terminals included', () => {
  for (const type of ['claude', 'terminal']) {
    const { context } = load();
    const labels = context.sessionMenuItems(session({ type })).map((item) => item.label);
    assert.ok(labels.includes('Rename…'), `${type}: ${labels.join(', ')}`);
    assert.equal(labels.indexOf('Rename…') + 1, labels.indexOf('Copy session ID'));
  }
});

test('every project session menu can star and unstar it', () => {
  const { context, calls } = load();
  const star = context.sessionMenuItems(session()).find((i) => i.label === 'Pin session');
  assert.ok(star);
  star.onClick();
  assert.deepEqual(calls.starred, ['s1']);
  assert.ok(context.sessionMenuItems(session({ starred: 1 })).some((i) => i.label === 'Unpin session'));
});

test('the menu item opens the rename dialog with the current name', async () => {
  const { context, calls } = load();
  const item = context.sessionMenuItems(session({ name: 'Login work' })).find((i) => i.label === 'Rename…');
  await item.onClick();
  assert.equal(calls.prompts.length, 1);
  assert.equal(calls.prompts[0].title, 'Rename session');
  assert.equal(calls.prompts[0].value, 'Login work');
});

test('a new name is saved and the projects reload', async () => {
  const { context, calls } = load({ answer: 'Login redesign' });
  const s = session();
  await context.renameSessionFlow(s);
  assert.deepEqual(JSON.parse(JSON.stringify(calls.renamed)), [{ id: 's1', name: 'Login redesign' }]);
  assert.equal(s.name, 'Login redesign');
  assert.equal(calls.loaded, 1);
});

test('the dialog starts from the AI title when the session has no name', async () => {
  const { context, calls } = load();
  await context.renameSessionFlow(session({ aiTitle: 'Login page fix' }));
  assert.equal(calls.prompts[0].value, 'Login page fix');
});

test('typing the session title back clears the custom name', async () => {
  const { context, calls } = load({ answer: 'Fix the login page' });
  const s = session({ name: 'Login work' });
  await context.renameSessionFlow(s);
  assert.deepEqual(JSON.parse(JSON.stringify(calls.renamed)), [{ id: 's1', name: null }]);
  assert.equal(s.name, null);
});

test('cancel or an unchanged name saves nothing', async () => {
  for (const answer of [null, 'Login work']) {
    const { context, calls } = load({ answer });
    const s = session({ name: 'Login work' });
    await context.renameSessionFlow(s);
    assert.equal(calls.renamed.length, 0);
    assert.equal(calls.loaded, 0);
    assert.equal(s.name, 'Login work');
  }
});

test('an OpenCode session has no Fork yet; Claude and Codex sessions do', () => {
  const { context } = load();
  const has = (runtime) => context.sessionMenuItems({ sessionId: 's', runtime, projectPath: '/p' }).some((i) => i.label === 'Fork');
  assert.equal(has('claude'), true);
  assert.equal(has('codex'), true);
  assert.equal(has('opencode'), false);
});
