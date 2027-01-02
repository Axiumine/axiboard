// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Squads of agents: the list with its members, what can be done with one, and the editor.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { VIEWS as SESSIONS } from '../../../src/views/sessions/index';
import { fieldsOf } from '../../../../src/common/unknown-values';
import { answer, notice, titleOfDialog, viewOf } from '../screen';
import { renderView } from '../support/screens';
import { at, shifted } from '../support/pick';
import { engine, open, project, row, store, type Computer } from './fixtures';
import { CATALOG, member, squad, squads } from './library-fixtures';

const answers = (over: Record<string, unknown> = {}) => ({
  'get-agent-catalog': CATALOG,
  'get-agent-squads': squads(),
  'duplicate-agent-squad': { id: 'copy' },
  'delete-agent-squad': { ok: true },
  'restore-agent-squad': { ok: true },
  'restore-default-squads': { ok: true },
  'get-agents-file': { text: '{}', count: 1 },
  'save-agent-squad': { id: 'made' },
  ...over,
});

async function list(over: Record<string, unknown> = {}, computer: Computer = {}) {
  const link = engine(computer, answers(over));
  const screen = await open('agents.settings', {}, link);
  return { link, screen };
}

test('a squad opens to its members, their parts and what is wrong with it', async () => {
  const broken = squad({ problem: 'Too few can work', members: [member({ problem: 'It is archived.' }), member({ agent: 'a1', name: 'Reviewer', part: 'Reviews' })] });
  const { screen } = await list({ 'get-agent-squads': squads([broken]) });
  assert.match(await screen.frame(), /▸ Interface squad/);
  await screen.press('return');
  const frame = await screen.frame();
  assert.match(frame, /@interface-squad · Axiboard · 2 members · 2 sessions at most/);
  assert.match(frame, /! Too few can work/);
  assert.match(frame, /! Financial Analyst: It is archived\./);
  assert.match(frame, /1\. Financial Analyst/);
  assert.match(frame, /2\. Reviewer/);
  assert.match(frame, /Reviews/);
  assert.ok(!screen.hints().some((hint) => hint.label === 'new squad'));
  await screen.press('down', 'return');
  assert.ok(!(await screen.frame()).includes('1. Financial Analyst'));
});

test('w shares a squad of the user’s in a repository; one of Axiboard’s, unchanged, has no share', async () => {
  const own = await list({ 'get-agent-squads': squads([squad({ origin: 'user' })]) });
  await own.screen.press('w');
  assert.deepEqual(own.screen.place(), { viewId: 'agents.share', target: { focusOn: { what: 'squad', id: 'interface-squad', name: 'Interface squad' } } });
  const usual = await list();
  assert.ok(!usual.screen.hints().some((hint) => hint.label === 'share in a repository'));
});

test('s starts a new squad session in the project, with the squad chosen', async () => {
  const { screen } = await list();
  await screen.press('s');
  assert.deepEqual(screen.place(), { viewId: 'sessions.squad', target: { projectId: 'p1', focusOn: { preset: 'interface-squad' } } });
});

test('with several projects s asks which, and with none says to add one', async () => {
  const link = engine({}, { ...answers(), ...store([project(), project({ id: 'p2', name: 'Another' })]) });
  const screen = await open('agents.settings', {}, link);
  await screen.press('s');
  assert.equal(titleOfDialog(screen), 'New squad in');
  await answer(screen, null);
  assert.equal(screen.place().viewId, 'agents.settings');
  await screen.press('s');
  await answer(screen, 'p2');
  assert.equal(screen.place().target.projectId, 'p2');
  const bare = engine({}, { ...answers(), ...store([]) });
  const other = await open('agents.settings', {}, bare);
  await other.press('s');
  assert.equal(notice(other), 'Add a project first: a session starts in a project.');
});

test('e edits, n makes one, d duplicates, and the list is read again', async () => {
  const { screen, link } = await list();
  await screen.press('e');
  assert.deepEqual(screen.place(), { viewId: 'agents.squad', target: { focusOn: { id: 'interface-squad' } } });
  await screen.press('n');
  assert.deepEqual(screen.place(), { viewId: 'agents.squad', target: {} });
  await screen.press('d');
  assert.deepEqual(link.callsOf('duplicate-agent-squad'), [['interface-squad']]);
  assert.equal(link.callsOf('get-agent-squads').length, 2);
  await screen.run(() => link.emit('agent-squads-changed'));
  assert.equal(link.callsOf('get-agent-squads').length, 3);
});

test('c copies the JSON of one squad', async () => {
  const { screen, link } = await list();
  await screen.press('c');
  assert.deepEqual(link.callsOf('get-agents-file'), [['squads', 'interface-squad']]);
  assert.match(notice(screen) ?? '', /clipboard|cannot copy/);
});

test('deleting and restoring ask first, each in the desktop words', async () => {
  const { screen, link } = await list({ 'get-agent-squads': squads([squad({ origin: 'changed' })], 1) });
  await screen.press('delete');
  assert.equal(titleOfDialog(screen), 'Delete Interface squad?');
  await answer(screen, false);
  await screen.press('delete');
  await answer(screen, true);
  assert.deepEqual(link.callsOf('delete-agent-squad'), [['interface-squad']]);
  await screen.press('r');
  assert.equal(titleOfDialog(screen), 'Restore Interface squad?');
  await answer(screen, false);
  await screen.press('r');
  await answer(screen, true);
  assert.deepEqual(link.callsOf('restore-agent-squad'), [['interface-squad']]);
  await shifted(screen, 'r');
  assert.equal(titleOfDialog(screen), 'Restore the squads of Axiboard?');
  await answer(screen, false);
  await shifted(screen, 'r');
  await answer(screen, true);
  assert.equal(link.callsOf('restore-default-squads').length, 1);
});

test('a refused delete is said', async () => {
  const { screen } = await list({ 'delete-agent-squad': { error: 'In use' } });
  await screen.press('delete');
  await answer(screen, true);
  assert.equal(notice(screen), 'In use');
});

test('squads that cannot be read again keep what was read, and say why', async () => {
  const { screen, link } = await list();
  link.answer('get-agent-squads', { error: 'No database' });
  await screen.run(() => link.emit('agent-squads-changed'));
  const frame = await screen.frame();
  assert.match(frame, /The squads could not be read\. No database/);
  assert.match(frame, /Interface squad/);
});

test('/ searches the squads, and an empty list says what a squad is', async () => {
  const { screen } = await list();
  await screen.press('/');
  await screen.type('zzz');
  assert.match(await screen.frame(), /No squad matches your search\./);
  await screen.press('escape');
  assert.match(await screen.frame(), /Interface squad/);
  const none = await list({ 'get-agent-squads': squads([]) });
  assert.match(await none.screen.frame(), /A squad is a group of agents/);
});

test('squads that cannot be read say why and can be asked again', async () => {
  const { screen, link } = await list({ 'get-agent-squads': { error: 'No database' } });
  assert.match(await screen.frame(), /The squads could not be read\. No database/);
  link.answer('get-agent-squads', squads());
  await screen.press('r');
  assert.match(await screen.frame(), /Interface squad/);
  const slow = await list({ 'get-agent-squads': () => new Promise(() => undefined) });
  assert.match(await slow.screen.frame(), /Reading the squads…/);
});

const computer: Computer = { 'get-agent-profiles': [row()] };

async function editor(id?: string, over: Record<string, unknown> = {}) {
  const link = engine(computer, answers(over));
  const screen = await open('agents.squad', id === undefined ? {} : { focusOn: { id } }, link);
  return { link, screen };
}

const saved = (link: ReturnType<typeof engine>) => fieldsOf(at(link.callsOf('save-agent-squad'), -1)[1]);

test('a new squad is written field by field, its members picked among those not in it, and saved', async () => {
  const { screen, link } = await editor();
  let frame = await screen.frame();
  assert.match(frame, /Create squad/);
  assert.match(frame, /\(empty\)/);
  await screen.press('return');
  await answer(screen, null);
  await screen.press('return');
  await answer(screen, 'Interface');
  await screen.press('down', 'return');
  assert.match(await screen.frame(), /Sessions choose a squad by it\./);
  await answer(screen, 'Builds screens');
  await screen.press('down', 'return');
  assert.equal(titleOfDialog(screen), 'Add a member…');
  await answer(screen, null);
  await screen.press('return');
  await answer(screen, '0');
  await screen.press('return');
  await answer(screen, '0');
  frame = await screen.frame();
  assert.match(frame, /1\. Interface squad/);
  assert.match(frame, /2\. Reviewer/);
  await screen.press('down', 'return');
  assert.equal(titleOfDialog(screen), 'How they work together');
  await answer(screen, 'In order.');
  await screen.press('ctrl+s');
  assert.equal(at(link.callsOf('save-agent-squad'), 0)[0], null);
  assert.deepEqual(saved(link), {
    name: 'Interface',
    purpose: 'Builds screens',
    how: 'In order.',
    members: [
      { squad: 'interface-squad', part: '' },
      { agent: 'a1', part: '' },
    ],
  });
});

test('a member is given its part, moved and taken out', async () => {
  const { screen, link } = await editor('interface-squad');
  assert.match(await screen.frame(), /Interface squad/);
  await screen.press('down', 'down', 'return');
  assert.equal(titleOfDialog(screen), 'Its part in the squad: Financial Analyst');
  await answer(screen, null);
  await screen.press('return');
  await answer(screen, 'Counts');
  await screen.press('shift+down');
  await screen.press('ctrl+s');
  assert.deepEqual(saved(link)['members'], [
    { agent: 'a1', part: 'Reviews' },
    { agent: 'financial-analyst', part: 'Counts' },
  ]);
  await screen.press('shift+up', 'delete');
  await screen.press('ctrl+s');
  assert.deepEqual(saved(link)['members'], [{ agent: 'a1', part: 'Reviews' }]);
  assert.equal(at(link.callsOf('save-agent-squad'), -1)[0], 'interface-squad');
});

test('what is written keeps to the limits of the desktop fields', async () => {
  const { screen, link } = await editor('interface-squad');
  await screen.press('return');
  await answer(screen, 'x'.repeat(70));
  await screen.press('down', 'down', 'return');
  await answer(screen, 'y'.repeat(500));
  await screen.press('ctrl+s');
  assert.equal(saved(link)['name'], 'x'.repeat(60));
  assert.deepEqual(saved(link)['members'], [
    { agent: 'financial-analyst', part: 'y'.repeat(400) },
    { agent: 'a1', part: 'Reviews' },
  ]);
});

test('a full squad says so, a member that cannot work says why, and a refused save stays', async () => {
  const many = Array.from({ length: 6 }, (_, place) => member({ agent: `m${place}`, slug: `m${place}`, name: `Member ${place}`, problem: place ? '' : 'It is archived.' }));
  const { screen } = await editor('interface-squad', { 'get-agent-squads': squads([squad({ members: many, how: 'Slowly' })]), 'save-agent-squad': { error: 'The squad has no name' } });
  const frame = await screen.frame();
  assert.match(frame, /A squad has 6 members at most\./);
  assert.match(frame, /! 1\. Member 0/);
  await screen.press('ctrl+s');
  assert.equal(notice(screen), 'The squad has no name');
  await screen.press('escape');
});

test('a squad that is gone is said', async () => {
  const { screen } = await editor('nothing');
  assert.match(await screen.frame(), /That squad is no longer there\./);
});

test('New squad opens with the squad of agents that was asked for', async () => {
  const presets = { presets: { pair: [{ name: 'lead', cli: 'claude' }], 'interface-squad': [{ name: 'lead', cli: 'claude' }] }, clis: ['claude'], squads: [{ id: 'interface-squad', name: 'Interface squad', purpose: 'Builds screens', sessions: 2 }] };
  const link = engine({}, { ...answers(), 'get-squad-presets': presets, 'get-harnesses': [] });
  const screen = await renderView(viewOf(SESSIONS, 'sessions.squad'), { projectId: 'p1', focusOn: { preset: 'interface-squad' } }, link, { width: 120, height: 50 });
  assert.match(await screen.frame(), /‹ Interface squad ›/);
});
