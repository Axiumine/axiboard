// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// New session and "Resume with options": where, with what, and what launch-session is asked.
import { fieldsOf } from '../../../src/common/unknown-values';
import { viewIn } from './support/pick';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Folder, Project } from '@axiboard/shared/remote/dto';
import { VIEWS } from '../../src/views/sessions/index';
import type { ViewDefinition } from '../../src/ui/contract';
import { firstPlace, newSpec, OTHER_PLACE, placeChoices, placesOf } from '../../src/views/sessions/new-model';
import { optionFields, optionsOf } from '../../src/views/sessions/options-form';
import { createFakeLink } from '../support/fake-link';
import { renderView } from './support/screens';

const view = (id: string): ViewDefinition => viewIn(VIEWS, id);

const project = (extra: Partial<Project> = {}): Project => ({ id: 'p1', name: 'Web', root: '/r/web', status: 'active', snoozedUntil: null, defaultCwd: null, folders: [], tracks: [], schedules: [], sessions: [], ...extra });
const tracked = project({
  tracks: [
    { id: 't1', name: 'API', status: 'active', cwd: '/r/api', cli: null, sessions: [] },
    { id: 't2', name: 'UI', status: 'active', cwd: null, cli: null, sessions: [] },
    { id: 't3', name: 'Old', status: 'done', cwd: null, cli: null, sessions: [] },
  ],
});
const folders: Folder[] = [
  { folder: 'x', projectPath: '/r/web', sessions: [] },
  { folder: 'y', projectPath: '/r/lib', sessions: [{ sessionId: 's1', projectPath: '/r/lib', name: 'Old one', runtime: 'claude' }] },
];

test('places are the projects and tracks, then other folders, with the one asked for first', () => {
  const places = placesOf([tracked, project({ id: 'p2', status: 'done' })], folders);
  assert.deepEqual(
    places.map((place) => place.key),
    ['p:p1', 't:t1', 't:t2', 'f:/r/lib'],
  );
  assert.equal(places[2]?.projectPath, '/r/web');
  const asked = placesOf([project()], folders, { folder: '/r/new', projectId: 'p1' });
  assert.equal(asked[0]?.key, 'w:/r/new');
  assert.equal(asked[0].projectId, 'p1');
  assert.equal(placesOf([project()], folders, { folder: '/r/new' })[0]?.projectId, undefined);
  assert.equal(placesOf([project()], folders, { folder: '/r/web', projectId: 'p1' })[0]?.key, 'p:p1');
  const many = Array.from({ length: 60 }, (_, at) => ({ folder: `f${at}`, projectPath: `/f/${at}`, sessions: [] }));
  assert.equal(placesOf([], many).length, 41);
  assert.equal(firstPlace(places, { projectId: 'p1' }), 'p:p1');
  assert.equal(firstPlace(places, { folder: '/r/lib' }), 'f:/r/lib');
  assert.equal(firstPlace(places, { folder: '/r/lib', projectId: 'zz' }), 'p:p1');
  assert.equal(firstPlace([], {}), OTHER_PLACE);
  assert.equal(placeChoices(places).at(-1)?.id, OTHER_PLACE);
});

test('a new session is asked with its place, options, first message and line of the plan', () => {
  const place = { key: 't', label: 'x', hint: 'y', projectPath: '/r', projectId: 'p1', trackId: 't1' };
  assert.deepEqual(newSpec({ place, runtime: 'claude', options: { a: 1 }, prompt: ' go ', planItem: { file: 'plan', itemText: 'i' } }), { mode: 'new', projectPath: '/r', runtime: 'claude', projectId: 'p1', trackId: 't1', options: { a: 1 }, initialPrompt: 'go', planItem: { file: 'plan', itemText: 'i' } });
  const folder = { key: 'f', label: '', hint: '', projectPath: '/f' };
  assert.deepEqual(newSpec({ place: folder, runtime: 'codex', options: {}, prompt: '', planItem: { file: 'plan', itemText: 'i' } }), { mode: 'new', projectPath: '/f', runtime: 'codex', options: {} });
  assert.deepEqual(newSpec({ place, runtime: 'terminal', options: { a: 1 }, prompt: 'x' }), { mode: 'new', projectPath: '/r', runtime: 'terminal', projectId: 'p1', trackId: 't1' });
});

const accounts = [
  { id: 'a', dir: '/a', label: 'Work', signedIn: true },
  { id: 'b', dir: '/b', label: 'Home', signedIn: true },
];

test('the options of a CLI are fields of a form, and come back as options', () => {
  const fields = optionFields('claude', {}, { accounts });
  const byId = new Map(fields.map((field) => [field.id, field]));
  assert.equal(byId.get('permissionMode')?.kind, 'choice');
  assert.equal(byId.get('worktree')?.kind, 'switch');
  assert.equal(byId.get('model')?.kind, 'text');
  assert.equal(byId.get('model')?.help, "Blank uses Claude's default. An alias or a full model name. Such as fable, opus, sonnet.");
  assert.equal(byId.get('appendSystemPrompt')?.kind, 'text');
  assert.equal(byId.get('claudeConfigDir')?.kind, 'choice');
  assert.ok(!byId.has('mcpEmulation'));
  assert.ok(!optionFields('claude', {}, { accounts: accounts.slice(0, 1) }).some((field) => field.id === 'claudeConfigDir'));
  assert.ok(!optionFields('claude', {}, { resume: true }).some((field) => field.id === 'worktree'));
  assert.ok(!optionFields('claude', {}, { without: ['worktree'] }).some((field) => field.id === 'worktree'));
  const set = optionFields('claude', { permissionMode: 'plan', worktree: true, model: 'opus' });
  assert.deepEqual(set.find((field) => field.id === 'permissionMode')?.value, 'plan');
  const options = optionsOf('claude', { permissionMode: '', effort: 'high', worktree: true, other: 'x' }, { model: 'sonnet', permissionMode: 'auto' }, {});
  assert.deepEqual(options, { permissionMode: null, dangerouslySkipPermissions: false, effort: 'high', worktree: true, model: 'sonnet' });
  assert.deepEqual(optionsOf('claude', { worktree: true, model: 'x' }, {}, { resume: true }), { model: 'x' });
  assert.deepEqual(optionsOf('claude', { worktree: true }, {}, { without: ['worktree'] }), {});
});

function engine(answers: Record<string, unknown> = {}) {
  return createFakeLink({
    'get-harnesses': [
      { id: 'claude', label: 'Claude', enabled: true },
      { id: 'codex', label: 'Codex', enabled: false },
    ],
    'get-claude-accounts': { accounts: [] },
    'get-effective-settings': { model: 'opus' },
    'get-project-tree': { projects: [tracked] },
    'get-projects': folders,
    'get-session-states': [],
    'get-session-notices': {},
    'get-confirmations': [],
    'launch-session': { sessionId: 'n1' },
    ...answers,
  });
}

test('a new session starts from the form, with the plan line it was asked for', async () => {
  const link = engine();
  const screen = await renderView(view('sessions.new'), { projectId: 'p1', focusOn: { prompt: 'Do it', planFile: 'plan', planText: 'Item' } }, link, { width: 100, height: 60 });
  assert.match(await screen.frame(), /First message/);
  await screen.press('ctrl+s');
  const spec = fieldsOf(link.callsOf('launch-session')[0]?.[0]);
  assert.equal(spec['initialPrompt'], 'Do it');
  assert.deepEqual(spec['planItem'], { file: 'plan', itemText: 'Item' });
  assert.equal(spec['projectId'], 'p1');
  assert.equal(screen.place().viewId, 'terminal.live');
  await screen.destroy();
});

test('another folder is typed, a missing one is refused, and escape leaves', async () => {
  const link = engine({ 'get-project-tree': { projects: [] }, 'get-projects': [] });
  const screen = await renderView(view('sessions.new'), {}, link, { width: 100, height: 60 });
  assert.match(await screen.frame(), /Folder/);
  await screen.press('ctrl+s');
  assert.match(await screen.frame(), /Choose a folder/);
  await screen.press('tab');
  await screen.type('/tmp/x');
  await screen.press('ctrl+s');
  const spec = fieldsOf(link.callsOf('launch-session')[0]?.[0]);
  assert.equal(spec['projectPath'], '/tmp/x');
  await screen.press('escape');
  await screen.destroy();
});

test('a terminal has no options, and a refusal is said', async () => {
  const link = engine({ 'get-harnesses': [], 'launch-session': { error: 'No shell' } });
  const screen = await renderView(view('sessions.new'), { folder: '/r/lib' }, link, { width: 100, height: 40 });
  const frame = await screen.frame();
  assert.ok(!frame.includes('First message'));
  await screen.press('ctrl+s');
  assert.match(await screen.frame(), /No shell/);
  await screen.destroy();
});

test('resume with options asks only what a resumed session reads', async () => {
  const link = engine();
  const screen = await renderView(view('sessions.new'), { focusOn: { resume: 's1' } }, link, { width: 100, height: 60 });
  const frame = await screen.frame();
  assert.match(frame, /Resume with options: Old one/);
  assert.ok(!frame.includes('Worktree'));
  await screen.press('ctrl+s');
  const spec = fieldsOf(link.callsOf('launch-session')[0]?.[0]);
  assert.equal(spec['mode'], 'resume');
  assert.equal(spec['sessionId'], 's1');
  await screen.press('escape');
  await screen.destroy();
  const gone = await renderView(view('sessions.new'), { focusOn: { resume: 'nope' } }, engine(), { width: 100 });
  assert.match(await gone.frame(), /no longer there/);
  await gone.destroy();
});

test('a view can ask for the CLI and the Claude account', async () => {
  const link = engine({
    'get-claude-accounts': { accounts },
    'get-harnesses': [
      { id: 'codex', label: 'Codex', enabled: true },
      { id: 'claude', label: 'Claude', enabled: true },
    ],
  });
  const screen = await renderView(view('sessions.new'), { folder: '/r/lib', focusOn: { runtime: 'claude', account: 'b' } }, link, { width: 100, height: 60 });
  await screen.press('ctrl+s');
  const spec = fieldsOf(link.callsOf('launch-session')[0]?.[0]);
  assert.equal(spec['runtime'], 'claude');
  assert.equal(fieldsOf(spec['options'])['claudeConfigDir'], 'b');
  await screen.destroy();
});
