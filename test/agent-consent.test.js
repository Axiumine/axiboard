// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The user's yes before a session's question to an agent goes to another provider (reasoning/consent.ts), kept apart
// from the voice's, and how a closed question runs for the session that asks (reasoning/cli-question.ts).
const { test, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const paths = require('../testing/paths');

const src = (name) => require(paths.file(`src/main/${name}`));
const { Consent, CONSENT_KEY, AGENT_CONSENT_KEY } = src('reasoning/consent.ts');
const { ReasoningProblem } = src('reasoning/problem.ts');
const { CliQuestions } = src('reasoning/cli-question.ts');
const { Confirmations } = src('manage/confirmations.ts');

const made = [];
afterEach(() => {
  for (const confirmations of made.splice(0)) confirmations.closeAll();
});

function consentWith(saved = {}) {
  const confirmations = new Confirmations({ changed() {} });
  made.push(confirmations);
  const settings = new Map(Object.entries(saved));
  const told = [];
  const consent = new Consent({
    confirmations: () => confirmations,
    answers: () => 'click',
    getSetting: (key) => settings.get(key),
    setSetting: (key, value) => settings.set(key, value),
    changed: (allowed) => told.push(allowed.map(({ provider }) => provider)),
  });
  const ask = (more = {}, signal = new AbortController().signal) => consent.mayAskAgent({ sessionId: 's', from: 'dev', agent: 'Reviewer', provider: 'codex', label: 'Codex', model: '', ...more }, signal);
  return { confirmations, settings, told, consent, ask };
}

test('the question says what leaves, where it goes and for how long, and a click answers it', async () => {
  const world = consentWith();
  const answer = world.ask({ model: 'gpt-5' });
  const [question] = world.confirmations.list();
  assert.deepEqual([question.title, question.sessionId, question.from, question.tool, question.answers], ['Let “Reviewer” answer with Codex?', 's', 'dev', 'ask_agent', undefined]);
  const details = question.details.map(({ value }) => value).join('\n');
  assert.match(details, /Secrets of a known shape are masked/);
  assert.match(details, /To the model of Codex \(gpt-5\), with your own login/);
  assert.match(details, /until you take it back in Settings › CLIs/);
  world.confirmations.answer(question.id, true);
  assert.equal(await answer, true);
  assert.deepEqual(world.settings.get(AGENT_CONSENT_KEY), ['codex']);
  assert.equal(await world.ask(), true);
  assert.equal(world.confirmations.list().length, 0, 'asked once');
});

test("a paired phone hears of the question and may answer it, and its yes is kept as the computer's is", async () => {
  const world = consentWith();
  const answer = world.ask();
  const [question] = world.confirmations.forPhones();
  assert.equal(question?.title, 'Let “Reviewer” answer with Codex?');
  assert.equal(world.confirmations.answerFromPhone(question.id, true), true);
  assert.equal(await answer, true);
  assert.deepEqual(world.settings.get(AGENT_CONSENT_KEY), ['codex']);
});

test('a no, or a question cancelled, keeps nothing', async () => {
  const world = consentWith();
  const refused = world.ask({ provider: 'opencode', label: 'OpenCode' });
  assert.match(world.confirmations.list()[0].details[1].value, /To the model of OpenCode, with.*the one of the model/);
  world.confirmations.answer(world.confirmations.list()[0].id, false);
  assert.equal(await refused, false);
  const stop = new AbortController();
  const cancelled = world.ask({}, stop.signal);
  stop.abort();
  assert.equal(await cancelled, false);
  assert.equal(world.settings.has(AGENT_CONSENT_KEY), false);
});

test('a session with a question already open is told to answer it first', async () => {
  const world = consentWith();
  const first = world.ask();
  await assert.rejects(world.ask({ provider: 'claude' }), (err) => err instanceof ReasoningProblem && /waits for the user already/.test(err.message));
  world.confirmations.answer(world.confirmations.list()[0].id, false);
  await first;
});

test('a yes to the voice is no yes for ask_agent, and the other way round', async () => {
  const voice = consentWith({ [CONSENT_KEY]: ['codex'] });
  voice.ask();
  assert.equal(voice.confirmations.list().length, 1);
  const agents = consentWith({ [AGENT_CONSENT_KEY]: ['codex'] });
  assert.equal(agents.consent.isLetOut({ provider: 'codex' }), false);
});

test('the settings show every CLI with a yes once, and taking one back takes both', () => {
  const world = consentWith({ [CONSENT_KEY]: ['codex', 'claude'], [AGENT_CONSENT_KEY]: ['codex', 'nonsense', 7] });
  assert.deepEqual(
    world.consent.allowed().map(({ provider }) => provider),
    ['codex', 'claude'],
  );
  world.consent.takeBack('codex');
  assert.deepEqual([world.settings.get(CONSENT_KEY), world.settings.get(AGENT_CONSENT_KEY), world.told], [['claude'], ['nonsense'], [['claude']]]);
});

test('a question to an agent runs as the session that asks, and Claude reads the long system text from a private file', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-ask-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));
  const contexts = [];
  const runs = [];
  const questions = new CliQuestions({
    contextOf: async (id, cli) => {
      contexts.push([id, cli]);
      return { launch: {}, env: {} };
    },
    run: async (spec) => {
      const at = spec.args.indexOf('--system-prompt-file');
      const file = spec.args[at + 1];
      runs.push({ args: spec.args, text: fs.readFileSync(file, 'utf8'), mode: fs.statSync(file).mode & 0o777, file });
      return { code: 0, stdout: JSON.stringify({ type: 'result', subtype: 'success', result: 'ok' }), stderr: '', timedOut: false, cancelled: false };
    },
    platform: 'linux',
    newOpencodeId: () => 'ses',
    hideSession() {},
    tmpDir,
    log: { error() {} },
  });
  const answer = await questions.ask({ cli: 'claude', model: '', effort: '', system: 'long system', user: 'u', schema: null, askedFor: 'sess-9', systemInFile: true }, new AbortController().signal);
  assert.equal(answer, 'ok');
  assert.deepEqual(contexts, [['sess-9', 'claude']]);
  assert.deepEqual([runs[0].text, runs[0].mode, runs[0].args.includes('long system')], ['long system', 0o600, false]);
  assert.equal(fs.existsSync(runs[0].file), false, 'gone with its folder');
});
