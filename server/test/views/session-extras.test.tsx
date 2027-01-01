// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Projects list, squad, note, "Continue in…" and the changes of a session, on screen.
import { fieldsOf } from '../../../src/common/unknown-values';
import { viewIn } from './support/pick';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { VIEWS } from '../../src/views/sessions/index';
import type { ViewDefinition } from '../../src/ui/contract';
import { createFakeLink } from '../support/fake-link';
import { V1 } from './fixtures';
import { renderView } from './support/screens';

const view = (id: string): ViewDefinition => viewIn(VIEWS, id);

const project = { id: 'p1', name: 'Web', root: '/r/web', status: 'active', snoozedUntil: null, defaultCwd: null, folders: [], tracks: [{ id: 't1', name: 'API', status: 'active', cwd: null, cli: null, sessions: [] }], schedules: [], sessions: [] };
const store = { 'get-project-tree': { projects: [project] }, 'get-projects': [], 'get-session-states': [], 'get-session-notices': {}, 'get-confirmations': [] };

test('the projects: their sessions, their menu and a new one', async () => {
  const link = createFakeLink({ ...store, 'get-project-plan': { plan: { phases: [], done: 0, total: 0, next: null }, todos: [] }, 'get-project-vcs': { git: true }, 'update-project': { ok: true } });
  const screen = await renderView(view('sessions.projects'), {}, link, { width: 120, height: 30 });
  assert.match(await screen.frame(), /\[WE] Web/);
  await screen.press('down', 'return');
  assert.equal(screen.place().viewId, 'sessions.project');
  await screen.press('.');
  await screen.type('Star');
  await screen.press('return');
  assert.equal(link.callsOf('update-project').length, 1);
  await screen.press('.', 'escape');
  await screen.press('n', 'escape');
  link.emit('project-plan-changed', 'p1');
  await screen.destroy();
});

test('the projects: none yet, a failed read, and no version control asked of an old engine', async () => {
  const empty = createFakeLink({ ...store, 'get-project-tree': { projects: [] } });
  const screen = await renderView(view('sessions.projects'), {}, empty);
  assert.match(await screen.frame(), /No projects yet/);
  await screen.press('return');
  await screen.destroy();
  const broken = createFakeLink({});
  const failed = await renderView(view('sessions.projects'), {}, broken);
  assert.match(await failed.frame(), /Error: /);
  await failed.destroy();
  const old = createFakeLink({ ...store, 'get-project-plan': () => Promise.reject(new Error('x')) }, { missing: ['get-project-vcs'] });
  const plain = await renderView(view('sessions.projects'), {}, old);
  await plain.press('down', '.', 'escape');
  await plain.destroy();
});

const squads = {
  presets: {
    pair: [
      { name: 'lead', cli: 'claude' },
      { name: 'reviewer', cli: 'codex' },
    ],
    solo: [{ name: 'lead', cli: 'claude' }],
  },
  clis: ['claude', 'codex', 'other'],
};

test('a squad is started for a goal, and a missing goal is refused', async () => {
  const link = createFakeLink({ ...store, 'get-squad-presets': squads, 'get-harnesses': [{ id: 'claude', label: 'Claude', enabled: true }], 'start-squad': { sessions: [{}] } });
  const screen = await renderView(view('sessions.squad'), { projectId: 'p1' }, link, { width: 120, height: 50 });
  assert.match(await screen.frame(), /New squad — Web/);
  await screen.press('ctrl+s');
  assert.match(await screen.frame(), /Write the goal/);
  await screen.press('tab');
  await screen.type('Ship it');
  await screen.press('ctrl+s');
  assert.deepEqual(link.callsOf('start-squad'), [[{ projectId: 'p1', trackId: null, presetId: 'pair', goal: 'Ship it', clis: { lead: 'claude', reviewer: 'codex' } }]]);
  link.answer('start-squad', { error: 'no CLI' });
  await screen.press('ctrl+s');
  assert.match(await screen.frame(), /no CLI/);
  link.answer('start-squad', { sessions: [{}], error: 'one failed' });
  await screen.press('ctrl+s');
  assert.match(await screen.frame(), /Not all of the squad started: one failed/);
  await screen.press('escape');
  await screen.destroy();
  const other = await renderView(view('sessions.squad'), {}, createFakeLink({ ...store, 'get-squad-presets': { presets: {}, clis: [] }, 'get-harnesses': [] }), { width: 100 });
  assert.match(await other.frame(), /New squad/);
  await other.destroy();
});

test('a squad of agents is offered by its name, with what it is for and how many sessions it may start', async () => {
  const ofAgents = { presets: { 'bug-squad': [{ name: 'lead', cli: 'codex' }], ...squads.presets }, clis: squads.clis, squads: [{ id: 'bug-squad', name: 'Bug squad', purpose: 'Finds bugs', sessions: 4 }] };
  const link = createFakeLink({ ...store, 'get-squad-presets': ofAgents, 'get-harnesses': [], 'start-squad': { sessions: [{}] } });
  const screen = await renderView(view('sessions.squad'), { projectId: 'p1' }, link, { width: 200, height: 50 });
  assert.match(await screen.frame(), /pair: lead, reviewer/);
  await screen.press('left');
  const frame = await screen.frame();
  assert.match(frame, /Bug squad/);
  assert.match(frame, /Finds bugs\. One session leads it/);
  await screen.press('tab');
  await screen.type('Fix it');
  await screen.press('ctrl+s');
  assert.deepEqual(link.callsOf('start-squad'), [[{ projectId: 'p1', trackId: null, presetId: 'bug-squad', goal: 'Fix it', clis: { lead: 'codex' } }]]);
  await screen.destroy();
  // "New squad…" of a squad opens with it chosen.
  const chosen = await renderView(view('sessions.squad'), { projectId: 'p1', focusOn: { preset: 'solo' } }, createFakeLink({ ...store, 'get-squad-presets': ofAgents, 'get-harnesses': [] }), { width: 200, height: 50 });
  assert.match(await chosen.frame(), /‹ solo: lead ›/);
  await chosen.destroy();
});

test('the note of a project is made on first use and saved with its version', async () => {
  let made = false;
  const link = createFakeLink({
    ...store,
    'read-project-file': () => (made ? { ok: true, content: 'hello', version: V1 } : { ok: false, error: 'missing' }),
    'create-project-file': () => {
      made = true;
      return { ok: true };
    },
    'save-project-file': { ok: true },
  });
  const screen = await renderView(view('sessions.note'), { projectId: 'p1' }, link, { width: 100, height: 30 });
  assert.match(await screen.frame(), /hello/);
  await screen.press('ctrl+s');
  assert.deepEqual(link.callsOf('save-project-file'), [['/r/web', 'note.md', 'hello', V1]]);
  assert.match(await screen.frame(), /Saved/);
  await screen.press('escape');
  await screen.destroy();
  const blank = createFakeLink({ ...store, 'read-project-file': { ok: true }, 'save-project-file': { ok: false, error: 'changed' } });
  const second = await renderView(view('sessions.note'), { projectId: 'p1' }, blank, { width: 100, height: 30 });
  await second.press('ctrl+s');
  assert.equal(blank.callsOf('save-project-file')[0]?.length, 3);
  await second.destroy();
  const gone = await renderView(view('sessions.note'), { projectId: 'gone' }, createFakeLink(store));
  assert.match(await gone.frame(), /Loading/);
  await gone.destroy();
});

const continuation = { title: 'Fix', cli: 'claude', projectPath: '/r/web', running: true, head: 'Read this first', instructions: 'Go on' };

test('a session is continued in another agent', async () => {
  const link = createFakeLink({
    'plan-continuation': continuation,
    'get-harnesses': [
      { id: 'claude', label: 'Claude', enabled: true },
      { id: 'codex', label: 'Codex', enabled: true },
    ],
    'get-effective-settings': null,
    'continue-session': { sessionId: 'n1' },
  });
  const screen = await renderView(view('sessions.handoff'), { sessionId: 's1' }, link, { width: 120, height: 60 });
  const frame = await screen.frame();
  assert.match(frame, /Continue session — Fix/);
  assert.match(frame, /still running/);
  await screen.press('right');
  assert.match(await screen.frame(), /sent to OpenAI/);
  await screen.press('ctrl+s');
  const spec = fieldsOf(link.callsOf('continue-session')[0]?.[1]);
  assert.equal(spec['runtime'], 'codex');
  assert.equal(spec['instructions'], 'Go on');
  assert.equal(screen.place().viewId, 'terminal.live');
  link.answer('continue-session', { error: 'no' });
  await screen.press('ctrl+s');
  assert.match(await screen.frame(), /no/);
  await screen.press('escape');
  await screen.destroy();
});

test('a continuation that cannot be planned says why, and OpenCode says who reads', async () => {
  const refused = createFakeLink({ 'plan-continuation': { error: 'no transcript' } });
  const screen = await renderView(view('sessions.handoff'), { sessionId: 's1' }, refused);
  assert.match(await screen.frame(), /no transcript/);
  await screen.destroy();
  const open = createFakeLink({ 'plan-continuation': { ...continuation, cli: 'opencode', running: false }, 'get-harnesses': [{ id: 'opencode', label: 'OpenCode', enabled: true }], 'get-effective-settings': {}, 'continue-session': {} });
  const second = await renderView(view('sessions.handoff'), { sessionId: 's1' }, open, { width: 120, height: 60 });
  assert.match(await second.frame(), /OpenCode model/);
  await second.press('ctrl+s');
  assert.match(await second.frame(), /Could not start/);
  await second.destroy();
  const none = createFakeLink({ 'plan-continuation': { ...continuation, cli: 'gemini' }, 'get-harnesses': [], 'get-effective-settings': {} });
  const third = await renderView(view('sessions.handoff'), { sessionId: 's1' }, none, { width: 100, height: 40 });
  assert.match(await third.frame(), /sent to gemini|Continue session/);
  await third.destroy();
});

const changes = [
  { id: 1, at: Date.now(), what: 'Ticked an item', before: ['[ ] a'], after: ['[x] a'], canUndo: true, undoneAt: null },
  { id: 2, at: Date.now(), what: 'Added a todo', before: [], after: ['b'], canUndo: false, undoneAt: Date.now() },
];

test('the changes of a session are shown and undone after a yes', async () => {
  const link = createFakeLink({ 'get-session-changes': changes, 'undo-session-change': { ok: false, error: 'It changed since' } });
  const screen = await renderView(view('sessions.changes'), { sessionId: 's1' }, link, { width: 100, height: 30 });
  const frame = await screen.frame();
  assert.match(frame, /- \[ ] a/);
  assert.match(frame, /Undone/);
  await screen.press('u', 'n');
  assert.equal(link.callsOf('undo-session-change').length, 0);
  await screen.press('u', 'y');
  assert.match(await screen.frame(), /It changed since/);
  await screen.press('down', 'u');
  assert.match(await screen.frame(), /\+ b/);
  await screen.destroy();
  const empty = await renderView(view('sessions.changes'), { sessionId: 's1' }, createFakeLink({ 'get-session-changes': [] }));
  assert.match(await empty.frame(), /Nothing to show/);
  await empty.destroy();
});

test('a squad and a continuation say that a CLI picked cannot start', async () => {
  const check = (id: unknown): unknown => (id === 'codex' ? { id, label: 'Codex', state: 'fix', text: 'Not found.', command: 'get-codex' } : { id, state: 'ok' });
  const link = createFakeLink({ ...store, 'get-squad-presets': squads, 'get-harnesses': [], 'check-installation-part': check });
  const squad = await renderView(view('sessions.squad'), { projectId: 'p1' }, link, { width: 120, height: 50 });
  assert.match(await squad.frame(), /Codex: Not found\.[\s\S]*To install it: get-codex/);
  // Each CLI of the squad is asked about once.
  assert.deepEqual(link.callsOf('check-installation-part'), [['claude'], ['codex']]);
  await squad.destroy();
  const agents = [
    { id: 'claude', label: 'Claude', enabled: true },
    { id: 'codex', label: 'Codex', enabled: true },
  ];
  const next = createFakeLink({ 'plan-continuation': continuation, 'get-harnesses': agents, 'get-effective-settings': null, 'check-installation-part': check });
  const handoff = await renderView(view('sessions.handoff'), { sessionId: 's1' }, next, { width: 120, height: 60 });
  assert.doesNotMatch(await handoff.frame(), /Not found/);
  await handoff.press('right');
  assert.match(await handoff.frame(), /Codex: Not found\./);
  await handoff.destroy();
});
