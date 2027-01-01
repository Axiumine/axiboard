// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The skills of an agent: a proposed one is read and decided with the words that were on screen.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { asWritten, proposalHead, skillReading, skillRow } from '../../../src/views/agents/skills-model';
import { assertInOrder } from '../../support/in-order';
import { answer, notice, titleOfDialog } from '../screen';
import { agent, engine, open, project, row, skill, store, type Computer } from './fixtures';

const proposal = { name: 'release-notes-2', description: 'When releasing', body: 'New steps.', sourceSessionId: 's', at: '2026-12-01T00:00:00Z' };
const proposed = skill({ id: 'k2', proposal, warnings: ['it runs a command'] });

test('a skill reads as on or off, used, broken, from elsewhere or waiting to be approved', () => {
  assert.equal(skillRow(skill(), '').detail, 'on · never used · When a release is made');
  assert.equal(skillRow(skill({ on: false, used: 2, invalid: ['npm run gone'] }), '').detail, 'off · 2 uses · 1 step no longer valid · When a release is made');
  assert.equal(skillRow(skill({ source: 'session' }), '/reviewer:release-notes').detail, 'on · /reviewer:release-notes · never used · proposed by a session · When a release is made');
  assert.equal(skillRow(skill({ on: false }), '').mark, '○');
  assert.equal(skillRow(skill(), '').mark, '●');
  assert.equal(skillRow(proposed, '').title, 'release-notes-2');
  assert.equal(skillRow(proposed, '').mark, '?');
});

const files = [{ path: 'scripts/run.sh', size: 1200 }];

test('what is read of a skill has its warnings and files before its text', () => {
  assert.equal(skillReading(skill({ warnings: ['it runs a command'] })), '**Look at these before approving**\n- it runs a command\n\n# release-notes\n\nWhen a release is made\n\nList the changes.');
  assert.equal(skillReading(skill({ invalid: ['npm run gone'] })), '**No longer valid**\n- npm run gone\n\n# release-notes\n\nWhen a release is made\n\nList the changes.');
  assert.match(skillReading(skill({ files })), /^\*\*Files it brings: f reads one\*\*\n- scripts\/run\.sh \(1k characters\)/);
});

test('what is said over a change names it, its source, its warnings and the files it brings or takes away', () => {
  const quoted = { ...proposal, quote: 'do it this way', files: [] };
  const head = proposalHead(skill({ files, proposal: quoted, warnings: ['hooks'] }), quoted, 'proposed by a session');
  assert.equal(head, 'A change to release-notes · proposed by a session\nFrom: “do it this way”\nLook at these before approving: hooks\nIt takes away: scripts/run.sh');
  const fresh = skill({ body: '', files: [], proposal: { ...proposal, files } });
  assert.equal(proposalHead(fresh, { ...proposal, files }, 'copied from computer'), 'A new skill: release-notes-2 · copied from computer\nFiles it brings (f reads one): scripts/run.sh (1k characters)');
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
  assert.equal(titleOfDialog(screen), 'Accept “release-notes-2”?');
  await answer(screen, false);
  assert.equal(link.callsOf('decide-agent-skill').length, 0);
  await screen.press('a');
  await answer(screen, true);
  await screen.press('return', 'r');
  assert.equal(titleOfDialog(screen), 'Reject “release-notes-2”?');
  await answer(screen, true);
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

test('a file whose marks would join when its escapes are gone is still read as it is written', async () => {
  const { screen } = await tab([skill({ files })], { 'get-agent-skill-file': () => ({ text: '``\u001b[0m`\n**as written**' }) });
  await screen.press('return', 'f');
  await answer(screen, 'scripts/run.sh');
  assert.match(await screen.frame(), /\*\*as written\*\*/);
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
  assert.equal(titleOfDialog(screen), 'Delete the skill "release-notes"?');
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
  { path: '/skills/b', name: 'b', description: 'Does b', source: 'computer', warnings: ['hooks'], files, leftOut: ['big.bin'] },
];

test('skills are imported from this computer or a project, several at once, with what to check said first', async () => {
  const { screen, link } = await tab([], { 'get-importable-skills': found });
  await screen.press('i');
  await answer(screen, null);
  await screen.press('i');
  await answer(screen, '');
  assertInOrder(await screen.frame(), 'Import skills · 0 ticked', '[ ] a', '[ ] b', 'check: hooks', 'computer · /skills/a', 'Each copy waits for your yes here');
  await screen.press('return');
  assert.equal(notice(screen), 'Tick the skills to copy: space ticks one');
  await screen.press('space', 'down', 'space');
  assertInOrder(await screen.frame(), '2 ticked', '[x] a', '[x] b', 'computer · /skills/b', 'with 1 more file · left out: big.bin', 'hooks');
  await screen.press('space');
  assert.match(await screen.frame(), /1 ticked/);
  await screen.press('space', 'return');
  assert.deepEqual(link.callsOf('get-importable-skills'), [[null]]);
  assert.deepEqual(link.callsOf('import-agent-skills'), [['a1', ['/skills/a', '/skills/b']]]);
  assert.match(await screen.frame(), /No skills\. n writes one/);
});

test('a project is looked in too; a place with no skills says so, and a refused import stays', async () => {
  const empty = await tab([]);
  await empty.screen.press('i');
  await answer(empty.screen, 'p1');
  assert.match(await empty.screen.frame(), /No skill found\./);
  assert.ok(!empty.screen.hints().some((hint) => hint.keys === 'space'));
  assert.deepEqual(empty.link.callsOf('get-importable-skills'), [['p1']]);
  await empty.screen.press('escape');
  assert.match(await empty.screen.frame(), /No skills\. n writes one/);
  const refused = await tab([], { 'get-importable-skills': found, 'import-agent-skills': { error: 'It changed' } });
  await refused.screen.press('i');
  await answer(refused.screen, '');
  await refused.screen.press('space', 'return');
  assert.equal(notice(refused.screen), 'It changed');
  assert.match(await refused.screen.frame(), /Import skills/);
});

test('a session a change came from is opened, and a skill that goes while read says so', async () => {
  const { screen, link } = await tab([proposed]);
  await screen.press('return');
  assert.match(await screen.frame(), /proposed by “a session”/);
  await screen.press('w');
  assert.deepEqual(screen.place(), { viewId: 'sessions.chat', target: { sessionId: 's' } });
  link.answer('get-agent-skills', []);
  await screen.run(() => link.emit('agent-profiles-changed'));
  assert.match(await screen.frame(), /That skill is no longer there/);
  await screen.press('escape');
  assert.match(await screen.frame(), /No skills\. n writes one/);
});

test('a skill of another CLI has no command, and a copied change says where it is from', async () => {
  const copied = skill({ id: 'k2', source: '/skills/a', proposal: { ...proposal, sourceSessionId: null } });
  const { screen } = await tab([copied, skill()], { 'get-agent-profile': agent({ cli: 'codex' }) });
  assert.ok(!(await screen.frame()).includes('/reviewer:release-notes'));
  await screen.press('return');
  assert.match(await screen.frame(), /copied from \/skills\/a/);
  assert.ok(!screen.hints().some((hint) => hint.keys === 'w'));
  const claude = await tab([skill()]);
  assert.match(await claude.screen.frame(), /\/reviewer:release-notes/);
});

test('a new skill a session proposes is a difference with nothing before it', async () => {
  const { screen } = await tab([skill({ body: '', proposal })]);
  await screen.press('return');
  assertInOrder(await screen.frame(), 'A new skill: release-notes-2', 'New steps.');
});

test('l drafts a skill out of a session', async () => {
  const { screen } = await tab([]);
  await screen.press('l');
  assert.deepEqual(screen.place(), { viewId: 'agents.learn', target: { focusOn: { mode: 'session', what: 'skill', profileId: 'a1' } } });
});
