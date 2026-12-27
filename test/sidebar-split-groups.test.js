// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sessions split in one page, in a project's drawer: one group in every grouping (views/projects/drawers-model.ts).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');

const { installSessionLaunches } = require('../testing/project-helpers-vm');
const { installProjectList } = require('../testing/project-list-vm');

// Arrays built inside a vm context have that context's prototypes.
const plain = (value) => JSON.parse(JSON.stringify(value));

const NOW = Date.parse('2026-11-25T11:00:00');
const at = (sessionId, extra = {}) => ({ sessionId, time: NOW, ...extra });

function groupingContext({ states = {}, sessions = [] } = {}) {
  const context = vm.createContext({
    sessionEventTime: (s) => s.time,
    sessionState: (s) => states[s.sessionId] || '',
    trackColors: () => ({ fg: '#fff' }),
    projectSessionsAll: (p) => [...p.sessions, ...p.tracks.flatMap((t) => t.sessions)],
    Date: class extends Date {
      static now() {
        return Date.parse('2026-11-25T12:00:00');
      }
    },
    sessionMap: new Map(sessions.map((s) => [s.sessionId, s])),
    cleanDisplayName: (name) => name,
    escapeHtml: String,
    escapeAttr: String,
  });
  installSessionLaunches(context);
  installProjectList(context);
  return context;
}

const drawerProject = () => ({
  id: 'p1',
  sessions: [at('loose'), at('pin-b', { starred: 1, pinRank: 1 }), at('old-pin', { starred: 1, time: NOW - 9e8 })],
  tracks: [{ id: 't1', name: 'API', sessions: [at('pin-a', { starred: 1, pinRank: 0 }), at('api')] }],
});

const pane = (a, b) => ({ split: 'row', ratio: 0.5, a, b });
const leaves = (first, ...others) => others.reduce((tree, id) => pane(tree, { session: id }), { session: first });

/** The sections of a project whose sessions are split as `layouts` ({ id: [ids, top left first] }) says. */
function splitSections(project, mode, layouts, options = {}) {
  const context = groupingContext(options);
  context.splitLayouts = () => Object.entries(layouts).map(([id, ids]) => ({ id, tree: leaves(...ids) }));
  return plain(context.groupSessions(project, mode)).map((g) => [g.key, g.sessions.map((s) => s.sessionId), (g.splits || []).map((x) => `${x.id}:${x.head.sessionId}`)]);
}

test('in every grouping the sessions of a page are one group, in the first section that has one of them', () => {
  const project = () => ({
    id: 'p1',
    sessions: [at('agent', { time: NOW - 5000 }), at('shell', { time: NOW - 10, launchedBy: 'lead' }), at('lead', { time: NOW - 9000 }), at('alone', { time: NOW - 4000 })],
    tracks: [
      { id: 't1', name: 'API', sessions: [at('api', { time: NOW - 100 })] },
      { id: 't2', name: 'Web', sessions: [at('web')] },
    ],
  });
  const layouts = { L1: ['agent', 'shell'] };
  // The shell runs, the agent beside it has stopped: the page is among what is live.
  assert.deepEqual(splitSections(project(), 'time', layouts, { states: { shell: 'running', alone: 'running' } }), [
    ['now', ['alone', 'agent', 'shell'], ['L1:agent']],
    ['today', ['web', 'api', 'lead'], []],
  ]);
  assert.deepEqual(
    splitSections(project(), 'state', layouts, { states: { shell: 'attention', agent: 'running' } }),
    [
      ['attention', ['agent', 'shell'], ['L1:agent']],
      ['idle', ['web', 'api', 'alone', 'lead'], []],
    ],
    'a section the group left empty is not shown',
  );
  assert.deepEqual(
    splitSections(project(), 'track', { L1: ['api', 'web'] }),
    [
      ['t1', ['api', 'web'], ['L1:api']],
      ['t2', [], []],
      ['general', ['shell', 'alone', 'agent', 'lead'], []],
    ],
    'a track keeps its heading, with its +',
  );
  const all = project();
  assert.deepEqual(splitSections(all, 'launcher', { L1: ['alone', 'shell'] }, { sessions: [...all.sessions, ...all.tracks.flatMap((t) => t.sessions)] }), [
    ['lead', ['alone', 'shell', 'lead'], ['L1:alone']],
    ['none', ['web', 'api', 'agent'], []],
  ]);
});

test('a star on one session of a page puts the page in Pinned, in the place of that star', () => {
  const project = drawerProject();
  assert.deepEqual(splitSections(project, 'time', { L1: ['loose', 'pin-b'] }, { states: { loose: 'running' } }), [
    ['pinned', ['pin-a', 'loose', 'pin-b', 'old-pin'], ['L1:loose']],
    ['today', ['api'], []],
  ]);
});

test('the name of a page goes to the next session when the first is archived, and one session alone is no group', () => {
  const project = drawerProject();
  const layouts = { L1: ['loose', 'api'] };
  assert.deepEqual(splitSections(project, 'time', layouts)[1], ['today', ['loose', 'api'], ['L1:loose']]);
  project.sessions.push({ sessionId: 'third', time: project.sessions[0].time });
  project.sessions.find((s) => s.sessionId === 'loose').archived = 1;
  assert.deepEqual(splitSections(project, 'time', { L1: ['loose', 'api', 'third'] })[1], ['today', ['api', 'third'], ['L1:api']]);
  assert.deepEqual(splitSections(project, 'time', layouts)[1][2], []);
});
