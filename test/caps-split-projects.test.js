// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Projects: a change with nothing in it, a folder whose name ends in a space in the project folder's .gitignore, and a
// terminal that the list of its project holds already.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { setup } = require('../testing/projects-fixture');
const { agentStore, NOW } = require('./helpers/agent-launch-rig');

const projects = require(srcPaths.file('projects'));
const cacheState = require(srcPaths.file('session-cache-state'));
const { buildProjectsFromCache } = require(srcPaths.file('session-cache-projects'));

/** The projects module on its fake db, with one project in a folder of its own. */
function withProject(t) {
  const app = setup();
  t.after(app.cleanup);
  const root = path.join(app.root, 'app');
  fs.mkdirSync(root);
  const at = '2026-01-01T00:00:00.000Z';
  app.db.insertProject({ id: 'p1', name: 'App', slug: 'app', root, status: 'active', created: at, modified: at });
  return { ...app, projectRoot: root };
}

test('a change with no patch changes nothing and tells no window', (t) => {
  const app = withProject(t);
  const result = projects.updateProject('p1');
  assert.equal(result.ok, true);
  assert.equal(app.db.getProject('p1').modified, '2026-01-01T00:00:00.000Z');
  assert.equal(app.notifications(), 0);
});

test('the spaces a folder name ends with are escaped in the .gitignore of the project folder', (t) => {
  const app = withProject(t);
  fs.mkdirSync(path.join(app.projectRoot, '.git'));
  const folder = path.join(app.projectRoot, 'notes  ');
  fs.mkdirSync(folder);
  app.db.upsertProjectFolder({ projectId: 'p1', path: folder });
  assert.equal(projects.ensureProjectGitignore(app.db.getProject('p1')), true);
  const lines = fs.readFileSync(path.join(app.projectRoot, '.gitignore'), 'utf8').split('\n');
  assert.ok(lines.includes('/notes\\ \\ /'), lines.join('\n'));
});

test('a plain terminal that its project already lists is not listed twice', () => {
  const at = '2026-01-01T00:00:00.000Z';
  const row = { sessionId: 't1', projectPath: '/work/app', summary: 'Cached', firstPrompt: '', created: at, modified: at, messageCount: 1 };
  const terminal = { isPlainTerminal: true, projectPath: '/work/app', _openedAt: 0 };
  cacheState.setRuntime({ DEFAULT_HARNESS: 'claude' }, () => {});
  cacheState.setCache({
    indexer: {},
    activeSessions: new Map([
      ['t1', terminal],
      ['t2', terminal],
    ]),
    db: { getAllMeta: () => new Map(), getAllCached: () => [row], getAllFolderMeta: () => new Map(), getSetting: () => null },
  });
  const [project] = buildProjectsFromCache();
  assert.deepEqual(
    project.sessions.map((s) => [s.sessionId, s.summary]),
    [
      ['t1', 'Cached'],
      ['t2', 'Terminal'],
    ],
  );
});

test('a terminal of a CLI the user added has its name on the row until it is given one, and says which CLI it is', () => {
  const mine = { isPlainTerminal: true, projectPath: '/work/app', _openedAt: 0, otherCli: { id: 'mine', name: 'Mine' } };
  cacheState.setRuntime({ DEFAULT_HARNESS: 'claude' }, () => {});
  cacheState.setCache({
    indexer: {},
    activeSessions: new Map([
      ['t1', mine],
      ['t2', mine],
      ['t3', { isPlainTerminal: true, projectPath: '/work/app', _openedAt: 0 }],
    ]),
    db: { getAllMeta: () => new Map([['t2', { name: 'Release', starred: 1 }]]), getAllCached: () => [], getAllFolderMeta: () => new Map(), getSetting: () => null },
  });
  const [project] = buildProjectsFromCache();
  assert.deepEqual(
    project.sessions.map((s) => [s.sessionId, s.type, s.name, s.summary, s.starred, s.otherCli]),
    [
      ['t1', 'terminal', 'Mine', 'Mine', 0, { id: 'mine', name: 'Mine' }],
      ['t2', 'terminal', 'Release', 'Mine', 1, { id: 'mine', name: 'Mine' }],
      ['t3', 'terminal', null, 'Terminal', 0, undefined],
    ],
  );
});

test('a session of an agent carries the agent on its row, and the others do not', () => {
  const agents = agentStore();
  agents.add('a');
  agents.store.links.linkSession({ sessionId: 's1', profileId: 'a', profileName: 'Old name', revision: 1, how: 'started', fromSessionId: null, projectId: 'p1', choices: null, toolLimit: null, startedAt: NOW });
  const at = '2026-01-01T00:00:00.000Z';
  const row = (sessionId) => ({ sessionId, projectPath: '/work/app', summary: sessionId, firstPrompt: '', created: at, modified: at, messageCount: 1 });
  cacheState.setRuntime({ DEFAULT_HARNESS: 'claude' }, () => {});
  cacheState.setCache({
    indexer: {},
    activeSessions: new Map(),
    db: { database: agents.database, getAllMeta: () => new Map(), getAllCached: () => [row('s1'), row('s2')], getAllFolderMeta: () => new Map(), getSetting: () => null },
  });
  const [project] = buildProjectsFromCache();
  assert.deepEqual(project.sessions.map((s) => [s.sessionId, s.agentId, s.agentName]).sort(), [
    ['s1', 'a', 'Agent a'],
    ['s2', undefined, undefined],
  ]);
});
