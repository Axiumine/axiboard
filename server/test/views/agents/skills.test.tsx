// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The skills of an agent: a proposed one is read and decided with the words that were on screen.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { asWritten, skillRow, skillText } from '../../../src/views/agents/skills-model';
import { answer, notice, titleOfDialog } from '../screen';
import { agent, engine, open, project, row, skill, store, type Computer } from './fixtures';

const proposal = { name: 'release-notes-2', description: 'When releasing', body: 'New steps.', sourceSessionId: 's', at: '2026-12-01T00:00:00Z' };
const proposed = skill({ id: 'k2', proposal, warnings: ['it runs a command'] });

test('a skill reads as on or off, used, broken or waiting to be approved', () => {
  assert.equal(skillRow(skill()).detail, 'on · never used · When a release is made');
  assert.equal(skillRow(skill({ on: false, used: 2, invalid: ['npm run gone'] })).detail, 'off · 2 uses · 1 step no longer valid · When a release is made');
  assert.equal(skillRow(skill({ on: false })).mark, '○');
  assert.equal(skillRow(skill()).mark, '●');
  assert.equal(skillRow(proposed).title, 'release-notes-2');
  assert.equal(skillRow(proposed).mark, '?');
});

test('what is read before approving is the proposal, with its warnings first', () => {
  assert.equal(skillText(proposed), '**Look at these before approving**\n- it runs a command\n\n# release-notes-2\n\nWhen releasing\n\nNew steps.');
  assert.equal(skillText(skill({ invalid: ['npm run gone'] })), '**No longer valid**\n- npm run gone\n\n# release-notes\n\nWhen a release is made\n\nList the changes.');
});

const files = [{ path: 'scripts/run.sh', size: 1200 }];

test('the files a skill brings, and those a change takes away, are named before its text', () => {
  assert.match(skillText(skill({ files })), /^\*\*Files it brings: f reads one\*\*\n- scripts\/run\.sh \(1k characters\)\n\n# release-notes/);
  const change = skillText(skill({ files, proposal: { ...proposal, files: [] } }));
  assert.match(change, /^\*\*Files it takes away\*\*\n- scripts\/run\.sh\n\n# release-notes-2/);
});

test('a file is shown as it is written, whatever marks it holds', () => {
  assert.equal(asWritten('echo ok'), '```\necho ok\n```');
  assert.equal(asWritten('```sh\necho\n````'), '`````\n```sh\necho\n````\n`````');
});

async function tab(skills: ReturnType<typeof skill>[], over: Computer = {}) {
  const link = engine(
    {
      'get-agent-profile': agent(),
      'get-agent-profiles': [row()],
      'get-agent-actions': [],
      'get-agent-sessions': { rows: [], total: 0 },
      'get-agent-skills': skills,
      'save-agent-skill': {},
      'decide-agent-skill': {},
      'set-agent-skill-on': {},
      'remove-agent-skill': {},
      'get-importable-skills': [],
      'import-agent-skills': {},
      ...over,
    },
    store([project(), project({ id: 'p9', name: 'Over', status: 'done' })]),
  );
  const screen = await open('agents.page', { focusOn: { id: 'a1' } }, link);
  await screen.press('4');
  return { link, screen };
}

test('accepting a proposal sends the words that were read; rejecting does too', async () => {
  const { screen, link } = await tab([proposed]);
  await screen.press('return');
  assert.match(await screen.frame(), /Proposed: not used until you accept it/);
  await screen.press('a');
  assert.match(await screen.frame(), /Accept this skill\? Enter allows it/);
  assert.deepEqual(link.callsOf('decide-agent-skill'), []);
  await screen.press('return');
  await screen.press('return', 'r');
  assert.deepEqual(link.callsOf('decide-agent-skill'), [
    ['k2', true, proposal],
    ['k2', false, proposal],
  ]);
});

test('a file is picked and read, of the change when it brings its own, and escape goes back to the text', async () => {
  const waiting = skill({ id: 'k2', files, proposal: { ...proposal, files } });
  const { screen, link } = await tab([waiting, skill({ files })], { 'get-agent-skill-file': (_id: unknown, _path: unknown, isWaiting: unknown) => ({ text: isWaiting === true ? 'echo new' : 'echo old' }) });
  await screen.press('return', 'f');
  await answer(screen, null);
  await screen.press('f');
  await answer(screen, 'scripts/run.sh');
  assert.match(await screen.frame(), /echo new/);
  await screen.press('escape');
  assert.match(await screen.frame(), /Proposed: not used until you accept it/);
  await screen.press('escape', 'down', 'return', 'f');
  await answer(screen, 'scripts/run.sh');
  assert.match(await screen.frame(), /echo old/);
  assert.deepEqual(link.callsOf('get-agent-skill-file'), [
    ['k2', 'scripts/run.sh', true],
    ['k1', 'scripts/run.sh', false],
  ]);
});

test('a skill in use is read under its name with nothing to decide, turned off and deleted', async () => {
  const { screen, link } = await tab([skill()]);
  await screen.press('return');
  assert.match(await screen.frame(), /List the changes\./);
  assert.ok(!screen.hints().some((hint) => hint.keys === 'a'));
  await screen.press('escape', 'space');
  assert.deepEqual(link.callsOf('set-agent-skill-on'), [['k1', false]]);
  link.answer('get-agent-skills', [skill({ on: false })]);
  await screen.run(() => link.emit('agent-profiles-changed'));
  assert.ok(screen.hints().some((hint) => hint.label === 'turn on'));
  await screen.press('space');
  assert.deepEqual(link.callsOf('set-agent-skill-on').at(-1), ['k1', true]);
  await screen.press('delete');
  assert.equal(titleOfDialog(screen), 'Delete this skill?');
  await answer(screen, false);
  await screen.press('delete');
  await answer(screen, true);
  assert.deepEqual(link.callsOf('remove-agent-skill'), [['k1']]);
});

test('a new skill asks its name and when it is used, then is written and saved', async () => {
  const { screen, link } = await tab([]);
  assert.match(await screen.frame(), /No skills\. n writes one, i imports one\./);
  for (const script of [[null], [' '], ['name', null], ['name', '  ']]) {
    await screen.press('n');
    for (const step of script) await answer(screen, step);
  }
  await screen.press('n');
  await answer(screen, ' triage ');
  await answer(screen, ' When a bug comes ');
  await screen.type('Steps');
  await screen.press('ctrl+s');
  assert.deepEqual(link.callsOf('save-agent-skill'), [['a1', { name: 'triage', description: 'When a bug comes', body: 'Steps' }]]);
});

test('editing a skill keeps its id and its body, and a refused save keeps the editor', async () => {
  const { screen, link } = await tab([skill()], { 'save-agent-skill': { error: 'That name is taken' } });
  await screen.press('e');
  await answer(screen, null);
  await screen.press('e');
  await answer(screen, 'renamed');
  await answer(screen, 'Then');
  await screen.press('ctrl+s');
  assert.deepEqual(link.callsOf('save-agent-skill'), [['a1', { id: 'k1', name: 'renamed', description: 'Then', body: 'List the changes.' }]]);
  assert.equal(notice(screen), 'That name is taken');
  assert.match(await screen.frame(), /renamed · 17 characters/);
  await screen.press('escape');
});

const found = [
  { path: '/skills/a', name: 'a', description: 'Does a', source: 'computer', warnings: [] },
  { path: '/skills/b', name: 'b', description: 'Does b', source: 'computer', warnings: ['hooks'] },
];

test('a skill is imported from this computer or a project, and what to check is said before', async () => {
  const { screen, link } = await tab([], { 'get-importable-skills': found });
  await screen.press('i');
  await answer(screen, null);
  await screen.press('i');
  await answer(screen, '');
  const [asked] = screen.hosts.dialogs.asked.get();
  assert.deepEqual(asked?.kind === 'pick' && asked.choices.map((one) => one.detail), ['Does a', 'check: hooks']);
  await answer(screen, null);
  assert.equal(link.callsOf('import-agent-skills').length, 0);
  await screen.press('i');
  await answer(screen, 'p1');
  await answer(screen, '/skills/b');
  assert.deepEqual(link.callsOf('get-importable-skills'), [[null], ['p1']]);
  assert.deepEqual(link.callsOf('import-agent-skills'), [['a1', ['/skills/b']]]);
});

test('a place with no skills says so', async () => {
  const { screen } = await tab([]);
  await screen.press('i');
  await answer(screen, 'p1');
  assert.equal(notice(screen), 'No skills were found there');
});
