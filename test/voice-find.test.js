// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a name that was said is the name of, and in which order the user is
// shown what there is by it.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');

const { Finder } = require(srcPaths.file('src/main/voice/find'));
const { likeness, withoutDots } = require(srcPaths.file('src/main/voice/names'));

test('a name is the same without accents, capitals and signs, and with its words joined or apart', () => {
  for (const [said, name] of [
    ['citta nuova', 'Città Nuova'],
    ['open code', 'OpenCode'],
    ['opencode', 'open-code'],
    ['voice control ts', 'voiceControl.ts'],
    ['a seaboard mobile', 'Axiboard Mobile'],
    ['axiboard', 'Axiboard'],
  ]) {
    assert.equal(likeness(said, name), 'same', `${said} / ${name}`);
  }
});

test('part of a name is whole words of it; a word that begins alike is only near', () => {
  assert.deepEqual(
    ['api', 'api acme', 'acm', 'acmi', 'ac', 'borsa', '', 'api borsa'].map((said) => likeness(said, 'Acme API')),
    ['part', 'part', 'near', 'near', null, null, null, 'near'],
  );
  assert.deepEqual([likeness('girasoli', 'Girasole'), likeness('gir', 'Girasole'), likeness('seaboard', 'Seaside'), likeness('acme', '***')], ['near', null, null, null]);
  // The app's name is forgiven only in a name that has it, with the same words after it.
  assert.deepEqual([likeness('a seaboard web', 'Axiboard Mobile'), likeness('girasole', 'Axiboard'), likeness('a seaboard', 'Seaboard')], [null, null, 'near']);
  assert.equal(withoutDots('index punto test dot ts'), 'index test ts');
});

const project = (id, more = {}) => ({ id, name: id.toUpperCase(), root: `/work/${id}`, ...more });
function finderOf({ projects = [project('a'), project('b')], sessions = {}, folders = {}, files = {}, plans, running = [] }) {
  const asked = [];
  const finder = new Finder({
    projects: { listProjects: () => projects, listProjectFolders: (id) => folders[id] ?? [], listProjectSessions: (id) => sessions[id] ?? [] },
    plans,
    isRunning: (id) => running.includes(id),
    fileNames: async (all) => {
      asked.push(all);
      return all.map((folder) => ({ folder, files: files[folder] ?? [] }));
    },
  });
  const find = (names, kinds, projectId = null) => finder.find({ names: [names].flat(), kinds: [kinds].flat(), projectId });
  return { finder, find, asked };
}
const idsOf = (found) =>
  Object.fromEntries(
    Object.entries(found)
      .filter(([, things]) => things.length)
      .map(([like, things]) => [like, things.map(({ id }) => id)]),
  );

test('sessions: those that run first, then the last used, once each, by the title the app shows', async () => {
  const { find } = finderOf({
    sessions: {
      a: [
        { sessionId: 'old', projectId: 'a', summary: 'Login', modified: '2026-01-01' },
        { sessionId: 'new', projectId: 'a', aiTitle: 'Login', firstPrompt: 'Parser', modified: '2026-02-01' },
        { sessionId: 'runs', projectId: 'b', name: 'login', aiTitle: 'Parser' },
        { sessionId: 'never', projectId: 'a', firstPrompt: 'login' },
        { sessionId: 'away', projectId: 'a', name: 'Login', archived: 1 },
        { sessionId: 'shell', projectId: 'a', name: 'Login', type: 'terminal' },
        { sessionId: 'untitled', projectId: 'a' },
      ],
      b: [{ sessionId: 'runs', projectId: 'b', name: 'login' }],
    },
    running: ['runs'],
  });
  const { same } = await find('login', 'session');
  assert.deepEqual(
    same.map(({ id, where }) => [id, where]),
    [
      ['runs', 'Session of B, running'],
      ['new', 'Session of A'],
      ['old', 'Session of A'],
      ['never', 'Session of A'],
    ],
  );
  assert.deepEqual(same[0].opens, { kind: 'session', sessionId: 'runs' });
  assert.deepEqual(idsOf(await find('parser', 'session')), {}, 'the name covers the other titles');
});

test('files: of the project the user is in, by name, without its ending, or by path; with no project there are none', async () => {
  const { find, asked } = finderOf({
    folders: { a: [{ path: '/work/a' }, { path: '/else/api' }] },
    files: { '/work/a': ['README.md', 'src/index.ts'], '/else/api': ['src/index.ts', 'docs/readme-old.md'] },
  });
  const readme = await find('readme', 'file', 'a');
  assert.deepEqual(asked, [['/work/a', '/else/api']]);
  assert.deepEqual(idsOf(readme), { same: ['/work/a/README.md'], part: ['/else/api/docs/readme-old.md'] });
  assert.deepEqual(readme.same[0], { kind: 'file', id: '/work/a/README.md', name: 'README.md', where: 'a', opens: { kind: 'file', projectId: 'a', folder: '/work/a', path: 'README.md' } });
  assert.deepEqual(
    (await find('src index punto ts', 'file', 'a')).same.map(({ where }) => where),
    ['a/src', 'api/src'],
  );
  assert.deepEqual([idsOf(await find('readme', 'file')), idsOf(await find('readme', 'file', 'gone'))], [{}, {}]);
});

test('phases and todos: the open ones, of the project in front or of all', async () => {
  const plans = {
    read: (id) =>
      id === 'b'
        ? { error: 'No plan' }
        : {
            ok: true,
            phases: [
              { id: `${id}1`, title: 'Phase 1: Login', done: false },
              { id: `${id}2`, title: 'Phase 2: Login', done: true },
              { id: `${id}3`, done: false, archivedAt: 'then' },
              { id: `${id}4`, done: false },
            ],
            todos: [{ id: `${id}t`, text: 'Fix the login', done: false }],
          },
  };
  const { find } = finderOf({ projects: [project('a'), project('b'), project('c')], plans });
  assert.deepEqual(idsOf(await find('login', ['phase', 'todo'])), { part: ['a1', 'c1', 'at', 'ct'] });
  const {
    part: [phase, todo],
  } = await find('login', ['phase', 'todo'], 'c');
  assert.deepEqual([phase.where, phase.opens, todo.where, todo.opens], ['Phase of C', { kind: 'project', projectId: 'c', tab: 'plan' }, 'Todo of C', { kind: 'project', projectId: 'c', tab: 'todos' }]);
  assert.deepEqual(idsOf(await finderOf({}).find('login', 'phase')), {}, 'no plans at all');
});

test('projects: the ones at work first, and the best way a name answers any of what was said', async () => {
  const { finder, find } = finderOf({ projects: [project('done', { status: 'done' }), project('acme', { status: 'active' })] });
  assert.deepEqual(
    finder.projects().map(({ id, where }) => [id, where]),
    [
      ['acme', 'Project'],
      ['done', 'Project, done'],
    ],
  );
  assert.deepEqual(idsOf(await find(['the acme', 'acme'], 'project')), { same: ['acme'] });
});
