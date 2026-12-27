// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The tools of the voice's model that put sessions to work: an empty one opens at once only on the user's own words, and
// a task, a message and a stop never without their answer to all of it.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createToolsApp, worldOnDisk } = require('../testing/voice-tools');

function setUp(t, given = {}) {
  const { world } = worldOnDisk(t);
  const app = createToolsApp({ world, ...given });
  // A question left open waits a minute for its answer, and node with it.
  t.after(() => {
    app.host.app.confirmations().closeAll();
  });
  return app;
}
const details = (app) => Object.fromEntries(app.question().details.map(({ label, value }) => [label, value]));
const launched = (app) => app.did.filter(([what]) => what === 'launch').map(([, spec]) => [spec.projectId, spec.runtime, spec.initialPrompt]);

test('an empty session opens at once in the project in front, or in the one the user named', async (t) => {
  const app = setUp(t);
  app.conversation.hears('Open codex on Bosco', 'hand');
  const { value } = await app.call('start_session', { project: 'Bosco', cli: 'codex' });
  assert.deepEqual(
    [value, app.conversation.resolve(value.project)],
    [
      { session: 's1', project: 'p2' },
      { kind: 'project', id: 'bosco' },
    ],
  );
  assert.deepEqual([app.steps[0].shown, app.steps[1].acted.outcome], [{ action: 'New session in', name: 'Bosco' }, 'The session was started.']);
  app.conversation.hears('Open claude', 'hand');
  await app.call('start_session', {});
  assert.deepEqual(
    [launched(app), app.question()],
    [
      [
        ['bosco', 'codex', undefined],
        ['vela', 'claude', undefined],
      ],
      undefined,
    ],
  );
});

test('what the user did not say is asked about: a project, a CLI or a model the model put in by itself', async (t) => {
  for (const args of [{ project: 'Bosco' }, { cli: 'opencode' }, { model: 'opus' }, { effort: 'high' }]) {
    const app = setUp(t);
    app.conversation.hears('Open a session', 'hand');
    assert.equal((await app.call('start_session', args)).value.status, 'waiting', JSON.stringify(args));
    assert.deepEqual([app.question().tool, launched(app)], ['start_more_empty_sessions', []]);
  }
  // Heard apart, or not quite as it is written.
  const app = setUp(t);
  app.conversation.hears('apri open code', 'hand');
  await app.call('start_session', { cli: 'opencode' });
  assert.equal(launched(app).length, 1);
  app.conversation.hears('apri open code su bosca', 'hand');
  assert.equal((await app.call('start_session', { cli: 'opencode' })).value.status, 'waiting', 'the project it leaves out was named');
  app.host.app.confirmations().closeAll();
  const { value, error } = await app.call('start_session', { project: 'bosca' });
  assert.ok(error ?? value.status === 'waiting', 'a name that is only near is not sure');
});

test('the one the user chose among several is theirs', async (t) => {
  const app = setUp(t);
  app.world.projects.push({ id: 'vela2', name: 'Vela mobile', root: '/nowhere', status: 'active' });
  app.conversation.hears('open a session on vel', 'hand');
  await app.call('start_session', { project: 'vel' });
  const { candidates, withChosen } = app.steps.at(-1);
  const { ref } = candidates.find(({ name }) => name === 'Vela');
  app.conversation.userChose(ref);
  assert.equal((await app.call('start_session', withChosen(ref))).value.status, undefined);
  assert.deepEqual(launched(app), [['vela', 'claude', undefined]]);
});

test('one that makes a worktree is asked about, and so is the fourth', async (t) => {
  const app = setUp(t);
  app.conversation.hears('start a session please', 'hand');
  for (let nth = 0; nth < 3; nth += 1) await app.call('start_session', {});
  assert.equal(launched(app).length, 3);
  const { value } = await app.call('start_session', {});
  assert.deepEqual([value.status, app.question().tool], ['waiting', 'start_more_empty_sessions']);
  await app.yes(value.requestId);
  assert.equal(launched(app).length, 4);
  app.world.settings.worktree = true;
  await app.call('start_session', {});
  assert.equal(app.question().tool, 'start_empty_session_in_worktree');
});

test('with a task the user reads it all first', async (t) => {
  const app = setUp(t);
  const { value } = await app.call('start_session', { project: 'Bosco', prompt: 'Write the tests' });
  assert.deepEqual([app.question().tool, app.question().answers, details(app).Prompt, launched(app)], ['start_session', 'voice-or-click', 'Write the tests', []]);
  assert.deepEqual(
    app.steps.map(({ is }) => is),
    ['begun', 'asked'],
  );
  assert.equal((await app.yes(value.requestId)).status, 'done');
  assert.deepEqual(launched(app), [['bosco', 'claude', 'Task:\nWrite the tests']]);
});

test('a message is sent on the yes, to the session as it is then', async (t) => {
  const app = setUp(t);
  const { value } = await app.call('send_to_session', { session: 'Trees', text: 'Go on\nwith the oaks' });
  assert.deepEqual([app.question().title, app.question().tool, app.question().projectId, details(app)], ['Send a message to a session', 'send_to_session', 'bosco', { Session: '"Trees"', Project: '"Bosco"', Message: 'Go on with the oaks' }]);
  assert.deepEqual(app.did, []);
  assert.equal((await app.yes(value.requestId)).status, 'done');
  assert.deepEqual([app.did, app.steps.at(-1).acted.outcome], [[['send', 'trees', 'Go on with the oaks']], 'The message was sent.']);
});

test('no message to a session that cannot take one, before the question or after it', async (t) => {
  const app = setUp(t);
  for (const [cannot, why] of [
    ['not-ready', /at work, waits/],
    ['has-draft', /a draft in its terminal/],
  ]) {
    app.answers.cannot = cannot;
    assert.match((await app.call('send_to_session', { text: 'x' })).error, why);
    assert.equal(app.question(), undefined);
  }
  app.answers.cannot = null;
  for (const [sent, why] of [
    ['not-ready', /at work, waits/],
    ['has-draft', /a draft/],
    ['failed', /could not be sent/],
  ]) {
    app.answers.sent = sent;
    const { value } = await app.call('send_to_session', { text: 'x' });
    const { status, message } = await app.yes(value.requestId);
    assert.equal(status, 'failed');
    assert.match(message, why);
  }
});

test('no message where a menu, a text or nobody knows what would take it: before the question, and after the yes', async (t) => {
  const app = setUp(t);
  for (const [inTheWay, why] of [
    ['menu', /shows a menu/],
    ['has-draft', /a draft in its terminal/],
    ['unread', /could not be read/],
  ]) {
    app.answers.inTheWay = inTheWay;
    assert.match((await app.call('send_to_session', { text: '1' })).error, why);
    assert.equal(app.question(), undefined);
    app.answers.inTheWay = null;
    const { value } = await app.call('send_to_session', { text: '1' });
    app.answers.inTheWay = inTheWay;
    const { status, message } = await app.yes(value.requestId);
    assert.equal(status, 'failed');
    assert.match(message, why);
  }
  assert.deepEqual(app.did, []);
});

test('a message that its CLI would take for a command is not sent', async (t) => {
  const app = setUp(t);
  for (const text of ['!rm -rf .', ' /clear', '# remember', '$x', '@file']) assert.match((await app.call('send_to_session', { text })).error, /has to be typed there/, text);
  assert.match((await app.call('send_to_session', { text: ' \n' })).error, /nothing to write/);
  assert.deepEqual([app.question(), app.did], [undefined, []]);
});

test("a stop takes the user's click", async (t) => {
  const app = setUp(t);
  assert.match((await app.call('stop_session', { session: 'Login tests' })).error, /not running/);
  const { value } = await app.call('stop_session', { session: 'Menu' });
  assert.deepEqual([app.question().title, app.question().answers, details(app)], ['Stop a session', 'click', { Session: '"Menu"', Project: '"Vela"' }]);
  assert.equal(app.host.app.confirmations().answerByVoice(app.question().id, true, Date.now() + 1000), 'click-only');
  assert.deepEqual(app.did, []);
  assert.equal((await app.yes(value.requestId)).status, 'done');
  assert.deepEqual([app.did, app.steps.at(-1).acted.outcome], [[['stop', 'menu']], 'The session was stopped.']);
  assert.match((await app.call('stop_session', { session: 'login' })).error, /the user is choosing/);
  assert.deepEqual(app.steps.at(-1).withChosen('s4'), { session: 's4' });
});

test('after a text of others only a click is a yes, and a session of no project says only its name', async (t) => {
  const app = setUp(t);
  await app.call('read_session');
  await app.call('send_to_session', { text: 'x' });
  assert.equal(app.question().answers, 'click');
  app.host.app.confirmations().closeAll();
  app.world.rows.set('trees', { sessionId: 'trees' });
  app.world.projects.pop();
  app.world.cached.set('trees', { ...app.world.cached.get('trees'), projectPath: '/nowhere' });
  app.world.live.set('trees', { ...app.world.live.get('trees'), projectPath: '/nowhere' });
  app.world.place = { view: 'session', projectId: null, sessionId: 'trees', tab: null };
  await app.call('stop_session');
  assert.deepEqual([app.question().projectId, details(app)], [undefined, { Session: '"Trees"' }]);
});
