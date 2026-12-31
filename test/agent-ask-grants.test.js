// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The reading of a session that a prepared ask gives a paired device (src/main/agents/ask-grants.ts): the computer adds
// it to the start of that very message by that agent, once and within ten minutes.
const test = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');
const { askWorld } = require('./helpers/agent-ask-world');
const { sessionsRig } = require('./helpers/ipc-sessions-terminals-coverage-world');

const { keepReading, startReading, takeReading } = require(paths.file('src/main/agents/ask-grants.ts'));

const AT = 1_000_000;
const TEN_MINUTES = 10 * 60_000;
const grant = (prompt, now = AT) => keepReading(prompt, { profileId: 'a1', sessionId: 's1' }, now);
/** The start a device asks for, as the Ask page sends it. */
const start = (initialPrompt, more = {}) => ({ mode: 'new', projectPath: '/work/fernwood-shop', options: { agentProfileId: 'a1', agentHow: 'asked', initialPrompt }, ...more });

test('the start of the prepared message by its agent reads the session, once', () => {
  grant('one');
  assert.deepEqual(takeReading(start('one'), AT), { continueFrom: 's1' });
  assert.deepEqual(takeReading(start('one'), AT), {});
  grant('two');
  assert.deepEqual(takeReading(start(undefined, { initialPrompt: 'two' }), AT), { continueFrom: 's1' }, 'the message beside the options');
});

test('no other start takes it, and it is still there for the right one', () => {
  grant('three');
  const options = start('three').options;
  for (const spec of [
    start('three and more'),
    start('three', { mode: 'resume' }),
    start('three', { mode: 'fork' }),
    { mode: 'new', options: { ...options, agentProfileId: 'a2' } },
    { mode: 'new', options: { ...options, agentHow: 'picked' } },
    { mode: 'new', options, initialPrompt: 'something else' },
    { mode: 'new' },
    {},
    null,
    undefined,
  ])
    assert.deepEqual(takeReading(spec, AT), {}, JSON.stringify(spec));
  assert.deepEqual(takeReading(start('three'), AT), { continueFrom: 's1' });
});

test('after its ten minutes it gives nothing, and is gone', () => {
  grant('four');
  assert.deepEqual(takeReading(start('four'), AT + TEN_MINUTES), { continueFrom: 's1' });
  grant('five');
  assert.deepEqual(takeReading(start('five'), AT + TEN_MINUTES + 1), {});
  assert.deepEqual(takeReading(start('five'), AT), {});
});

test('the clock of the computer is used when none is given', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: AT });
  keepReading('six', { profileId: 'a1', sessionId: 's1' });
  keepReading('seven', { profileId: 'a1', sessionId: 's1' });
  assert.deepEqual(takeReading(start('six')), { continueFrom: 's1' });
  t.mock.timers.tick(TEN_MINUTES + 1);
  assert.deepEqual(takeReading(start('seven')), {});
});

test('only the eight prepared last are kept, one prepared again among them', () => {
  for (let at = 1; at <= 8; at += 1) grant(`kept ${at}`);
  grant('kept 1');
  grant('kept 9');
  assert.deepEqual(takeReading(start('kept 2'), AT), {}, 'the oldest goes');
  for (const prompt of ['kept 1', 'kept 3', 'kept 9']) assert.deepEqual(takeReading(start(prompt), AT), { continueFrom: 's1' }, prompt);
});

test('an ask that may read is kept for the device that prepared it, and one that may not is not', async () => {
  const { call, request, agent } = askWorld();
  for (const [mayRead, expected] of [
    [false, {}],
    [true, { continueFrom: 'claude' }],
  ]) {
    const { options } = await call('prepare-agent-ask', request({ fromSessionId: 'claude', mayRead, question: `May it read: ${mayRead}?` }));
    assert.equal(options.agentProfileId, agent.id);
    assert.deepEqual(takeReading({ mode: 'new', options }), expected);
  }
});

test('launch-session adds the reading to what the computer says of the start, whatever the device said', async () => {
  const { rec } = sessionsRig();
  keepReading('launch me', { profileId: 'a1', sessionId: 's1' });
  const spec = start('launch me');
  assert.deepEqual(await rec.invoke('launch-session', spec), { launched: spec, trusted: { origin: 'phone', continueFrom: 's1' } });
  assert.deepEqual(await rec.invoke('launch-session', spec), { launched: spec, trusted: { origin: 'phone' } });
});

test('a start that is refused or falls leaves the reading for the next try, and one that starts takes it', async () => {
  keepReading('try again', { profileId: 'a1', sessionId: 's1' });
  const spec = start('try again');
  const given = [];
  const starting = (answer) =>
    startReading(spec, async (reading) => {
      given.push(reading);
      if (answer instanceof Error) throw answer;
      return answer;
    });
  assert.deepEqual(await starting({ error: 'No login' }), { error: 'No login' });
  await assert.rejects(starting(new Error('The connection fell')), /The connection fell/);
  assert.deepEqual(await starting({ ok: true }), { ok: true });
  assert.deepEqual(await starting({ error: 'No login' }), { error: 'No login' });
  assert.deepEqual(await starting({ ok: true }), { ok: true });
  assert.deepEqual(given, [{ continueFrom: 's1' }, { continueFrom: 's1' }, { continueFrom: 's1' }, {}, {}]);
});
