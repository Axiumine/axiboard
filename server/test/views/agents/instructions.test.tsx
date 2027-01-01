// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The instructions of an agent: the change that waits, read and decided; a text tried first; the exact text; and what
// was saved elsewhere while one is written.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assertInOrder } from '../../support/in-order';
import { answer, notice, titleOfDialog } from '../screen';
import { agent, engine, open, row, type Computer } from './fixtures';

const proposal = { profileId: 'a1', instructions: 'Read every change, twice.', by: 'user', sourceSessionId: null, at: '2026-12-02T00:00:00Z' };
const result = (version: string, pass: boolean) => ({ caseId: 'c1', caseName: 'Cart', version, pass, checks: [] });
const run = { id: 'r', profileId: 'a1', state: 'done', against: 'proposal', revision: 3, proposalAt: proposal.at, labels: ['v3', 'proposal'], cases: 1, done: 2, total: 2, error: '', startedAt: 'x', decided: '', results: [result('before', false), result('after', true)] };
const trials = (over: object = {}) => ({ cases: [], proposal, run: null, calibration: null, busyWith: null, ...over });

async function section(over: Computer = {}, answers: Record<string, unknown> = {}) {
  const link = engine(
    {
      'get-agent-profile': agent(),
      'get-agent-profiles': [row()],
      'get-agent-actions': [],
      'get-agent-trials': trials(),
      'get-agent-context': { text: 'You are the Reviewer.', memoryUsed: 0, memoryBudget: 6000 },
      'decide-agent-proposal': { ok: true },
      'propose-agent-instructions': { ok: true },
      'update-agent-profile': {},
      ...over,
    },
    answers,
  );
  const screen = await open('agents.page', { focusOn: { id: 'a1' } }, link);
  await screen.press('2');
  return { link, screen };
}

test('a change that waits is said, read as a difference or whole, and accepted', async () => {
  const { screen, link } = await section();
  assert.match(await screen.frame(), /A change of the instructions waits \(yours, to try first\)\. p reads it\./);
  await screen.press('p');
  assertInOrder(await screen.frame(), 'A change of the instructions · yours, to try first', 'Not tried yet. It is not used until you accept it.', 'Read every change, twice.');
  // "[" and "]" are the difference's own while it is on screen.
  await screen.press(']', '[');
  assert.match(await screen.frame(), /Not tried yet/);
  await screen.press('w');
  assert.match(await screen.frame(), /The instructions as proposed/);
  await screen.press('escape', 'a');
  assert.equal(titleOfDialog(screen), 'Accept this change of the instructions?');
  assert.equal(link.callsOf('decide-agent-proposal').length, 0);
  await answer(screen, true);
  assert.deepEqual(link.callsOf('decide-agent-proposal'), [['a1', true]]);
  assert.match(await screen.frame(), /Revision 3/);
  // Closed, "]" changes section again.
  await screen.press(']');
  assert.match(await screen.frame(), /No answer for get-agent-memory/);
});

test('it says who proposed it and what the trials found, is discarded after a yes, and leads to the trials', async () => {
  const folders = { 'get-projects': [{ folder: 'f', projectPath: '/w', sessions: [{ sessionId: 's9', projectPath: '/w', name: 'Fix the cart' }] }] };
  const proposed = { 'get-agent-trials': trials({ proposal: { ...proposal, by: 'session', sourceSessionId: 's9' }, run }) };
  const { screen, link } = await section(proposed, folders);
  await screen.press('p');
  assertInOrder(await screen.frame(), 'proposed by “Fix the cart”', 'Trials: from 0/1 to 1/1.');
  await screen.press('d');
  assert.equal(titleOfDialog(screen), 'Discard this change of the instructions?');
  await answer(screen, false);
  assert.equal(link.callsOf('decide-agent-proposal').length, 0);
  await screen.press('d');
  await answer(screen, true);
  assert.deepEqual(link.callsOf('decide-agent-proposal'), [['a1', false]]);
  await screen.press('p', 't');
  assert.match(await screen.frame(), /Compare two versions/);
});

test('a refused decision stays on the change, and escape leaves it', async () => {
  const { screen } = await section({ 'decide-agent-proposal': { error: 'It changed' } });
  await screen.press('p', 'a');
  await answer(screen, true);
  assert.equal(notice(screen), 'It changed');
  assert.match(await screen.frame(), /Not tried yet/);
  await screen.press('escape');
  assert.match(await screen.frame(), /Revision 3/);
});

test('a change that came while the question stood is not the one that is accepted', async () => {
  const { screen, link } = await section();
  await screen.press('p', 'a');
  link.answer('get-agent-trials', trials({ proposal: null }));
  await answer(screen, true);
  assert.equal(notice(screen), 'Another change waits now: read it first.');
  assert.equal(link.callsOf('decide-agent-proposal').length, 0);
});

test('x shows what a session receives from these instructions, and escape returns', async () => {
  const { screen } = await section({ 'get-agent-trials': trials({ proposal: null }) });
  assert.ok(!screen.hints().some((hint) => hint.keys === 'p'));
  await screen.press('x');
  await answer(screen, '');
  assert.match(await screen.frame(), /What it receives in No project/);
  await screen.press('escape');
  assert.match(await screen.frame(), /Revision 3/);
});

test('a text is tried first once it differs: it waits as a change and nothing is saved', async () => {
  const { screen, link } = await section();
  await screen.press('e');
  assert.ok(!screen.hints().some((hint) => hint.keys === 'ctrl+t'));
  await screen.type(' Twice.');
  await screen.press('ctrl+t');
  assert.equal(link.callsOf('propose-agent-instructions').length, 1);
  assert.match(String(link.callsOf('propose-agent-instructions')[0]?.[1]), /Twice\./);
  assert.match(notice(screen) ?? '', /^Kept as a change that waits/);
  assert.match(await screen.frame(), /Revision 3/);
});

test('what was saved elsewhere replaces what was not typed into, and is said over what was', async () => {
  const { screen, link } = await section();
  await screen.press('e');
  const changed = async (instructions: string): Promise<void> => {
    link.answer('get-agent-profile', agent({ instructions }));
    await screen.run(() => link.emit('agent-profiles-changed'));
  };
  await changed('Saved from the window.');
  assert.match(await screen.frame(), /Saved from the window\./);
  await screen.type(' Mine.');
  await changed('Saved again.');
  const frame = await screen.frame();
  assert.match(frame, /The saved instructions changed after you began/);
  assert.match(frame, /Mine\./);
});

test('what was typed and not saved is kept by agent, and dropped when it is saved or discarded', async () => {
  const { screen, link } = await section();
  const kept = (): string => screen.hosts.stores.drafts.read('agent-instructions:a1');
  await screen.press('e');
  await screen.type(' Mine.');
  assert.match(kept(), /Mine\./);
  await screen.press('ctrl+s');
  assert.equal(kept(), '');
  await screen.press('e');
  await screen.type(' Again.');
  await screen.press('escape');
  await answer(screen, true);
  assert.equal(kept(), '');
  assert.equal(link.callsOf('update-agent-profile').length, 1);
});

test('a text left unsaved is said, opened again, and said to be of an older version', async () => {
  const { screen } = await section();
  await screen.run(() => {
    screen.hosts.stores.drafts.keep('agent-instructions:a1', 'Left over from before.');
    screen.hosts.stores.drafts.keep('agent-instructions-base:a1', 'An older version.');
  });
  assert.match(await screen.frame(), /Changes not saved are kept: e goes on with them\./);
  await screen.press('e');
  assertInOrder(await screen.frame(), 'The saved instructions changed after you began', 'Left over from before.');
});
