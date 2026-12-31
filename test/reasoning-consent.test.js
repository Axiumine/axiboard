// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Before anything goes to a model that is not on this computer the user is
// asked, once for each CLI; only a yes is kept.
const { afterEach, test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');

const { Consent, CONSENT_KEY } = require(srcPaths.file('src/main/reasoning/consent'));
const { ReasoningProblem } = require(srcPaths.file('src/main/reasoning/problem'));
const { Confirmations } = require(srcPaths.file('src/main/manage/confirmations'));

const CODEX = { provider: 'codex', label: 'Codex', model: '', effort: '' };

const made = [];
afterEach(() => {
  for (const confirmations of made.splice(0)) confirmations.closeAll();
});

function asking(saved) {
  const confirmations = new Confirmations({ changed() {} });
  made.push(confirmations);
  const settings = new Map([[CONSENT_KEY, saved]]);
  const told = [];
  const consent = new Consent({
    confirmations: () => confirmations,
    answers: () => 'voice-or-click',
    getSetting: (key) => settings.get(key),
    setSetting: (key, value) => settings.set(key, value),
    changed: (allowed) => {
      told.push(allowed.map(({ label }) => label));
    },
  });
  return { confirmations, settings, consent, told, ask: (by = CODEX, signal = new AbortController().signal) => consent.mayGoOut(by, signal), kept: () => settings.get(CONSENT_KEY) };
}

test('the first time it is asked, with what goes out and where; a yes is kept for that CLI alone', async () => {
  const world = asking();
  const asked = world.ask({ ...CODEX, model: 'gpt' });
  const [question] = world.confirmations.list();
  assert.deepEqual([question.title, question.sessionId, question.answers, question.where], ['Let Codex think about your tasks?', 'user:voice', 'voice-or-click', 'computer']);
  assert.match(question.details.map(({ value }) => value).join('\n'), /names of your projects[\s\S]*To the model of Codex \(gpt\), with your own login/);
  world.confirmations.answer(question.id, true);
  assert.deepEqual([await asked, world.kept(), await world.ask(), world.confirmations.list()], [true, ['codex'], true, []]);
  const other = world.ask({ ...CODEX, provider: 'claude', label: 'Claude Code' });
  assert.match(world.confirmations.list()[0].details[1].value, /^To the model of Claude Code, with/);
  world.confirmations.answer(world.confirmations.list()[0].id, true);
  await other;
  assert.deepEqual(world.kept(), ['codex', 'claude']);
});

test('a no, a question closed or cancelled: nothing is kept, and it is asked again', async () => {
  const world = asking(['claude', 7]);
  const refused = world.ask();
  world.confirmations.answer(world.confirmations.list()[0].id, false);
  assert.equal(await refused, false);
  const cancel = new AbortController();
  const cancelled = world.ask(CODEX, cancel.signal);
  cancel.abort();
  assert.deepEqual([await cancelled, world.confirmations.list(), world.kept()], [false, [], ['claude', 7]]);
});

test('with another question open it says so', async () => {
  const world = asking();
  void world.ask();
  await assert.rejects(world.ask(), (err) => err instanceof ReasoningProblem && /^Another question of the voice waits for you/.test(err.message));
});

test('a yes is for the CLI with any model and account of it, and the question says so; with OpenCode the company is that of the model', async () => {
  const world = asking();
  const text = () =>
    world.confirmations
      .list()[0]
      .details.map(({ value }) => value)
      .join('\n');
  const first = world.ask({ ...CODEX, model: 'gpt-a' });
  assert.match(text(), /Any model and any account of it may, until you take it back in Settings › CLIs & sessions\./);
  assert.doesNotMatch(text(), /company/);
  world.confirmations.answer(world.confirmations.list()[0].id, true);
  await first;
  assert.equal(await world.ask({ ...CODEX, model: 'gpt-b' }), true);
  const other = world.ask({ provider: 'opencode', label: 'OpenCode', model: 'a/b', effort: '' });
  assert.match(text(), /OpenCode \(a\/b\), with your own login\..* The company that gets it is the one of the model, whichever you choose\./);
  world.confirmations.answer(world.confirmations.list()[0].id, false);
  await other;
});

test('what a CLI can do and gets is what is true of it: Codex is closed, and reads the instructions the user wrote for it', async () => {
  const world = asking();
  const saidOf = async (provider) => {
    const asked = world.ask({ provider, label: provider, model: '', effort: '' });
    const [{ id, details }] = world.confirmations.list();
    world.confirmations.answer(id, false);
    await asked;
    return details.map(({ value }) => value).join('\n');
  };
  const codex = await saidOf('codex');
  assert.match(codex, /\(its AGENTS\.md\) go too, as in every session of it\. No other file and no recording\.\n.*It works closed, without the network and without your files\./);
  assert.doesNotMatch(codex, /no tool/);
  assert.match(await saidOf('opencode'), /the plan too\. No file and no recording\.\n.*It gets no tool: it can only answer\./);
  // It alone is ever given a picture, and never by this yes alone.
  assert.match(await saidOf('claude'), /No file and no recording\. A picture of a window goes only when you ask to be shown where a step is, or say yes to a step that uses the screen\.\n.*It gets no tool: it can only answer\./);
});

test('a yes taken back is asked for again, and the others stay', async () => {
  const world = asking(['claude', 'codex', 'unknown', 7]);
  assert.deepEqual(world.consent.allowed(), [
    { provider: 'claude', label: 'Claude Code' },
    { provider: 'codex', label: 'Codex' },
  ]);
  world.consent.takeBack('codex');
  assert.deepEqual([world.consent.isLetOut({ provider: 'codex' }), world.consent.isLetOut({ provider: 'claude' }), world.told], [false, true, [['Claude Code']]]);
  const asked = world.ask();
  world.confirmations.answer(world.confirmations.list()[0].id, true);
  assert.deepEqual([await asked, world.told.at(-1)], [true, ['Claude Code', 'Codex']]);
});
