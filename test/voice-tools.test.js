// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The tools of the voice's model that read, find, open and write down, over projects on the disk: what a name can be,
// what the model gets of what it reads, and what is never read or written, whatever the model asks.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const srcPaths = require('../testing/paths');
const { addSession } = require('../testing/manage-app');
const { createToolsApp, worldOnDisk } = require('../testing/voice-tools');

const { cut, cutMiddle, forModel } = require(srcPaths.file('src/main/voice/tools/for-model'));
const { VoiceConversation } = require(srcPaths.file('src/main/voice/conversation'));
const { SCREENS } = require(srcPaths.file('src/main/voice/tools/screens'));
const { plain } = require(srcPaths.file('src/main/voice/words'));
const { watchTool } = require(srcPaths.file('src/main/voice/tools/watch'));

const json = (value) => JSON.parse(JSON.stringify(value));
/** What is done at once is only what the user asks for (conversation.ts): here all of it. */
const ALL = 'show me the files, write a draft for menu, a note in Bosco, and tell me when menu, login page or login tests is done';
/** The same, of what is in front, with what is written there. */
const HERE = 'write in the notes, or in the draft: ';

function setUp(t, given = {}) {
  const { world, top } = worldOnDisk(t);
  const app = createToolsApp({ world, ...given });
  app.conversation.hears(ALL, 'hand');
  const use = async (name, args) => {
    const result = await app.call(name, args);
    assert.equal(result.ok, true, result.error);
    return json(result.value);
  };
  const refused = async (name, args) => {
    const result = await app.call(name, args);
    assert.equal(result.ok, false, JSON.stringify(result));
    return result.error;
  };
  return { ...app, top, use, refused };
}
const several = ({ steps }) => steps.find(({ is }) => is === 'several');
const done = ({ steps }) => steps.find(({ is }) => is === 'done')?.acted;

test('every tool has a name of its own, and arguments that are checked', (t) => {
  const { control } = setUp(t);
  const tools = control.tools();
  assert.deepEqual(tools.map(({ name }) => name).sort(), [
    'add_note',
    'find',
    'improve_draft',
    'list_projects',
    'list_sessions',
    'put_draft',
    'read_axiboard',
    'read_file',
    'read_plan',
    'read_session',
    'run_app_command',
    'search_messages',
    'send_to_session',
    'show_card',
    'start_session',
    'stop_session',
    'update_plan',
    'watch',
  ]);
  assert.ok(tools.every(({ inputSchema }) => inputSchema.additionalProperties === false));
});

test('what the model gets is short, with references for ids and nothing that says nothing', () => {
  const conversation = new VoiceConversation(() => {});
  assert.deepEqual(forModel({ sessionId: 'a', projectId: 'b', id: 'x', folder: '/f', title: `  two\n lines ${'x'.repeat(300)}`, unread: false, note: '', n: 0, list: [{ projectId: 'b' }] }, conversation), {
    sessionRef: 's1',
    projectRef: 'p2',
    title: `two lines ${'x'.repeat(190)}…`,
    n: 0,
    list: [{ projectRef: 'p2' }],
  });
  assert.deepEqual([cut(' a  b ', 5), cut('abcdef', 3), cutMiddle(' abc ', 5), cutMiddle('0123456789', 4)], ['a b', 'abc…', 'abc', '01 […] 89']);
});

test('read_axiboard gives one part, how it is by default', async (t) => {
  const app = setUp(t);
  const { overview } = await app.use('read_axiboard');
  assert.ok(overview);
  assert.deepEqual(
    app.steps.map(({ is, shown }) => [is, shown]),
    [
      ['begun', { action: 'Read how Axiboard is' }],
      ['done', undefined],
    ],
  );
  assert.deepEqual(Object.keys(await app.use('read_axiboard', { part: 'waiting' })), ['waiting']);
  assert.deepEqual(app.steps[0].shown, { action: 'Read the waiting' });
});

test('list_projects and list_sessions: the open ones, or those of the project that is named', async (t) => {
  const app = setUp(t);
  app.world.projects.push({ id: 'old', name: 'Old', root: '/nowhere', status: 'done' });
  assert.deepEqual(
    (await app.use('list_projects')).map(({ name }) => name),
    ['Vela', 'Bosco'],
  );
  assert.deepEqual(
    (await app.use('list_projects', { archived: true })).map(({ name, done: isDone }) => [name, isDone]),
    [
      ['Vela', undefined],
      ['Bosco', undefined],
      ['Old', true],
    ],
  );
  const titles = async (args) => (await app.use('list_sessions', args)).sessions.map(({ title, state }) => [title, state]);
  assert.deepEqual((await titles({})).sort(), [
    ['Login page', 'idle'],
    ['Menu', 'working'],
    ['Trees', 'idle'],
  ]);
  assert.deepEqual((await titles({ project: 'vela' })).sort(), [
    ['Login page', 'idle'],
    ['Login tests', 'closed'],
    ['Menu', 'working'],
  ]);
  assert.deepEqual(app.steps[0].shown, { action: 'Read the sessions of', name: 'Vela' });
  for (let nth = 0; nth < 25; nth += 1) addSession(app.world, `more-${nth}`, { project: 'bosco', live: {} });
  const { sessions, more } = await app.use('list_sessions');
  assert.deepEqual([sessions.length, more], [20, 8]);
  assert.match(await app.refused('list_sessions', { project: 'xyzzy' }), /^Nothing is called "xyzzy"/);
});

test('read_session gives the last messages, long ones without their middle, and search_messages what was said', async (t) => {
  const app = setUp(t);
  app.world.messages.login = [
    { role: 'user', text: 'Draw it' },
    { role: 'assistant', text: `start ${'x'.repeat(2000)} end` },
  ];
  const read = await app.use('read_session');
  assert.deepEqual([read[0], read[1].text.length < 1300, read[1].text.endsWith(' end')], [{ role: 'user', text: 'Draw it' }, true, true]);
  assert.equal(app.conversation.answersFor('start_session'), 'click');
  app.world.found = () => [{ sessionId: 'trees', snippet: 'an oak', id: 'trees' }];
  for (const args of [{ query: 'oak' }, { query: 'oak', project: 'Bosco' }]) assert.ok(Array.isArray(await app.use('search_messages', args)));
  assert.deepEqual(app.steps[0].shown, { action: 'Search the sessions', name: 'oak' });
});

test('a name that may be of several: the user chooses, and the call is the same with the one they chose', async (t) => {
  const app = setUp(t);
  assert.match(await app.refused('read_session', { session: 'login', last: 2 }), /the user is choosing/);
  const { candidates, withChosen } = several(app);
  assert.deepEqual(candidates.map(({ name, where }) => [name, where]).sort(), [
    ['Login page', 'Session of Vela, running'],
    ['Login tests', 'Session of Vela'],
  ]);
  const chosen = candidates.find(({ name }) => name === 'Login tests').ref;
  assert.deepEqual(withChosen(chosen), { session: chosen, last: 2 });
  await app.use('read_session', withChosen(chosen));
  assert.deepEqual(app.steps[0].shown, { action: 'Read the session', name: 'Login tests' });
  assert.match(await app.refused('read_session', { session: 'xyzzy' }), /^Nothing is called "xyzzy"/);
  // Each tool that takes a name goes on with the one that is chosen.
  app.world.projects.push({ id: 'vela2', name: 'Vela mobile', root: app.top, status: 'active' }, { id: 'vela3', name: 'Vela web', root: app.top, status: 'active' });
  const cases = [
    ['list_sessions', { project: 'vel' }, 'project'],
    ['search_messages', { query: 'oak', project: 'vel' }, 'project'],
    ['read_file', { file: 'readme', project: 'vel' }, 'project'],
    ['read_file', { file: 'pars' }, 'file'],
    ['find', { query: 'x', project: 'vel' }, 'project'],
    ['put_draft', { text: 'x', session: 'login' }, 'session'],
    ['watch', { session: 'login' }, 'session'],
    ['add_note', { text: 'x', project: 'vel' }, 'project'],
    ['read_plan', { project: 'vel' }, 'project'],
    ['send_to_session', { text: 'x', session: 'login' }, 'session'],
    ['start_session', { project: 'vel' }, 'project'],
  ];
  for (const [name, args, key] of cases) {
    const error = await app.refused(name, args);
    assert.match(error, /the user is choosing/, name);
    const next = several(app).withChosen('ref');
    assert.deepEqual([next[key], next.query, next.text], ['ref', args.query, args.text], name);
  }
});

test('nothing in front and nothing named: it says what is missing', async (t) => {
  const app = setUp(t);
  app.world.place = null;
  assert.match(await app.refused('read_session'), /^No session is in front/);
  assert.match(await app.refused('add_note', { text: 'x' }), /^No project is in front/);
});

test('read_file reads the beginning of a text of the project', async (t) => {
  const app = setUp(t);
  const vela = path.join(app.top, 'vela');
  fs.writeFileSync(path.join(vela, 'README.md'), '# Vela\nA boat.');
  fs.writeFileSync(path.join(vela, 'src/index.ts'), 'x'.repeat(6000));
  fs.writeFileSync(path.join(vela, 'logo.png'), Buffer.from([1, 0, 2]));
  assert.deepEqual(await app.use('read_file', { file: 'readme' }), { file: 'README.md', text: '# Vela\nA boat.' });
  const long = await app.use('read_file', { file: 'index' });
  assert.deepEqual([long.text.length, long.more], [5000, 'Only the beginning is here.']);
  assert.match(await app.refused('read_file', { file: 'logo.png' }), /not text/);
  assert.match(await app.refused('read_file', { file: 'gone.md' }), /not there any more/);
  fs.mkdirSync(path.join(vela, 'gone.md'));
  assert.match(await app.refused('read_file', { file: 'gone.md' }), /not a file/);
});

test('never a file that may hold secrets, by its name or by what it is a link to, nor one outside the project', async (t) => {
  const app = setUp(t);
  const vela = path.join(app.top, 'vela');
  for (const file of ['.env', 'local.sh']) {
    fs.writeFileSync(path.join(vela, file), 'KEY=secret');
    assert.match(await app.refused('read_file', { file }), /may hold secrets/);
  }
  fs.symlinkSync(path.join(vela, '.env'), path.join(vela, 'README.md'));
  assert.match(await app.refused('read_file', { file: 'README.md' }), /may hold secrets/);
  fs.writeFileSync(path.join(app.top, 'other.txt'), 'elsewhere');
  fs.symlinkSync(path.join(app.top, 'other.txt'), path.join(vela, 'outside.txt'));
  assert.match(await app.refused('read_file', { file: 'outside.txt' }), /outside the project/);
  // A folder that is attached is of the project; one that is gone is not looked at.
  app.world.folders.vela = [
    { path: path.join(app.top, 'gone'), mode: 'in-place' },
    { path: app.top, mode: 'in-place' },
  ];
  assert.equal((await app.use('read_file', { file: 'outside.txt' })).text, 'elsewhere');
});

test('"this project" is the one in front, but where one is called so', async (t) => {
  const app = setUp(t);
  const noted = async (project) => {
    app.conversation.hears(`${HERE}buy bread, in ${project}`, 'hand');
    await app.use('add_note', { project, text: 'Buy bread' });
    assert.ok(done(app), 'at once, with no question');
    return app.steps.find(({ is }) => is === 'begun').shown.name;
  };
  for (const here of ['current project', 'Questo progetto', 'progetto corrente', 'qui']) assert.equal(await noted(here), 'Vela', here);
  app.world.projects[1].name = 'Current project';
  assert.equal(await noted('current project'), 'Current project');
  assert.deepEqual(
    ['vela', 'bosco'].map((name) => fs.readFileSync(path.join(app.top, name, 'note.md'), 'utf8')),
    ['- Buy bread\n'.repeat(4), '- Buy bread\n'],
  );
  assert.equal((await app.call('read_session', { session: 'this session' })).ok, true);
  app.world.place = null;
  assert.match(await app.refused('add_note', { project: 'this project', text: 'x' }), /^No project is in front/);
});

test('find shows what has that name, of the project in front, and opens nothing', async (t) => {
  const app = setUp(t);
  const found = await app.use('find', { query: 'parser' });
  assert.deepEqual([found.match, found.found.map(({ kind }) => kind)], ['many', ['file', 'file']]);
  assert.deepEqual(
    done(app).things.map(({ name }) => name),
    ['parser.ts', 'parser.test.ts'],
  );
  assert.equal(done(app).outcome, '');
  assert.deepEqual(app.did, []);
  await app.use('find', { query: 'payments', kind: 'phase', project: 'Vela' });
  assert.deepEqual(
    done(app).things.map(({ kind }) => kind),
    ['phase'],
  );
  await app.use('find', { query: 'xyzzy' });
  assert.deepEqual([done(app).things, done(app).outcome], [[], 'Nothing is called "xyzzy".']);
});

test('run_app_command opens a screen, and says so when it cannot', async (t) => {
  const app = setUp(t);
  assert.deepEqual(await app.use('run_app_command', { command: 'project-files' }), { screen: 'open' });
  assert.deepEqual([app.did, app.steps[0].shown, done(app).outcome], [[['run', { kind: 'command', id: 'project-files' }]], { action: 'Project Files' }, 'Done.']);
  app.answers.ran = { outcome: 'refused', why: 'No project is open.' };
  assert.equal(await app.refused('run_app_command', { command: 'project-files' }), 'No project is open.');
  app.answers.ran = { outcome: 'nothing' };
  assert.match(await app.refused('run_app_command', { command: 'project-files' }), /^It could not be shown now/);
  assert.match(await app.refused('run_app_command', { command: 'stop-session' }), /"command" must be one of/);
});

test('improve_draft opens its window: nothing leaves the computer before the user presses Improve there', async (t) => {
  const app = setUp(t);
  assert.deepEqual(await app.use('improve_draft'), { window: 'open' });
  assert.deepEqual(app.did, [['run', { kind: 'command', id: 'improve-prompt' }]]);
  assert.match(done(app).outcome, /Press Improve/);
});

test('show_card shows lines as names, each on one line', async (t) => {
  const app = setUp(t);
  await app.use('show_card', { title: 'To do', lines: ['One\u202E', 'Two\nlines'] });
  const { card } = done(app);
  assert.deepEqual([card.title, card.isChoice, card.rows.length], ['To do', false, 2]);
  assert.doesNotMatch(JSON.stringify(card), /\\n|\u202E/);
  assert.equal(app.conversation.answersFor('start_session'), 'voice-or-click');
});

test('put_draft writes where the user writes, and sends nothing', async (t) => {
  const app = setUp(t);
  app.conversation.hears(`${HERE}go on`, 'hand');
  assert.deepEqual(await app.use('put_draft', { text: 'Go on' }), { draft: 'written, not sent' });
  assert.deepEqual([app.did, app.steps[0].shown], [[['put', 'login', 'Go on']], { action: 'Write a draft in', name: 'Login page' }]);
  app.answers.put = { ok: false, error: 'It is not open.' };
  app.conversation.hears('write a draft for menu: go on', 'hand');
  assert.equal(await app.refused('put_draft', { text: 'Go on', session: 'menu' }), 'It is not open.');
});

test('add_note writes one line at the end of the notes pad, and only there', async (t) => {
  const app = setUp(t);
  const pad = path.join(app.top, 'vela', 'note.md');
  app.conversation.hears(`${HERE}buy bread`, 'hand');
  await app.use('add_note', { text: 'Buy\n  bread' });
  assert.equal(fs.readFileSync(pad, 'utf8'), '- Buy bread\n');
  assert.equal(done(app).outcome, 'At the end of its notes: "Buy bread"');
  fs.writeFileSync(pad, 'mine, with no new line');
  for (const text of ['More', 'Again']) {
    app.conversation.hears(HERE + text, 'hand');
    await app.use('add_note', { text });
  }
  assert.equal(fs.readFileSync(pad, 'utf8'), 'mine, with no new line\n- More\n- Again\n');
  assert.match(await app.refused('add_note', { text: ' \n ' }), /nothing to write/);
  app.conversation.hears('a note in Bosco: x', 'hand');
  const elsewhere = path.join(app.top, 'elsewhere');
  fs.writeFileSync(elsewhere, 'kept');
  fs.symlinkSync(elsewhere, path.join(app.top, 'bosco', 'note.md'));
  assert.match(await app.refused('add_note', { text: 'x', project: 'Bosco' }), /nothing was written/);
  assert.equal(fs.readFileSync(elsewhere, 'utf8'), 'kept');
  app.world.projects[1].root = path.join(app.top, 'elsewhere');
  assert.equal(await app.refused('add_note', { text: 'x', project: 'Bosco' }), 'Axiboard could not complete this call.');
});

test('watch says once that a session is done, waits or has ended, and refuses one that does not work now', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'] });
  const app = setUp(t);
  assert.match(await app.refused('watch', { session: 'Login page' }), /^It is not working now/);
  assert.match(await app.refused('watch', { session: 'Login tests' }), /^It is not running/);
  assert.deepEqual(app.did, []);
  const events = app.core.live;
  const change = async (channel, args, state) => {
    app.world.live.set('menu', { ...app.world.live.get('menu'), ...state });
    events.onEvent(channel, args);
    for (let turn = 0; turn < 20; turn += 1) await Promise.resolve();
  };
  const told = () => app.did.splice(0).map(([, id, title, body]) => [id, title, body]);
  assert.deepEqual(await app.use('watch', { session: 'Menu' }), { watch: 'on' });
  await app.use('watch', { session: 'Menu' });
  // Its turn is over, and it waits for another session: not done, and it may still be watched.
  const awaiting = { since: 1, until: 2, for: [{ kind: 'session', sessionId: 'login' }] };
  await change('cli-busy-state', ['menu', false], { busy: false, awaiting });
  assert.deepEqual(told(), []);
  assert.deepEqual(await app.use('watch', { session: 'Menu' }), { watch: 'on' });
  await change('session-awaiting', ['menu', null, null], { awaiting: undefined });
  assert.deepEqual(told(), [['menu', 'The session you asked about', 'It has finished.']]);
  await change('cli-busy-state', ['menu', true], { busy: true });
  await app.use('watch', { session: 'Menu' });
  await change('cli-busy-state', ['menu', false], { busy: false });
  assert.deepEqual(told(), [['menu', 'The session you asked about', 'It has finished.']], 'once, however often it was asked');
  await change('cli-busy-state', ['menu', true], { busy: true });
  await app.use('watch', { session: 'Menu' });
  await change('session-attention', ['menu', true], { attention: true });
  events.onEvent('cli-busy-state', ['menu', true]);
  for (let turn = 0; turn < 20; turn += 1) await Promise.resolve();
  assert.deepEqual(
    told().map(([, , body]) => body),
    ['It waits for you.'],
  );
  await change('cli-busy-state', ['menu', true], { busy: true, attention: false });
  await app.use('watch', { session: 'Menu' });
  await change('process-exited', ['menu', 0, null, false], { exited: true, busy: false });
  assert.deepEqual(
    told().map(([, , body]) => body),
    ['It is not running any more.'],
  );
  await change('cli-busy-state', ['menu', true], { busy: true, exited: false });
  await app.use('watch', { session: 'Menu' });
  t.mock.timers.tick(24 * 60 * 60 * 1000);
  for (let turn = 0; turn < 20; turn += 1) await Promise.resolve();
  assert.match(told()[0][2], /^It still works after a day/);
});

test('after a text of others, what is free is asked too, unless the user asks for it since and nothing is written', async (t) => {
  // A watch waits for a day.
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const app = setUp(t);
  const free = [
    ['add_note', { text: 'the key goes to them' }, 'Add a note'],
    ['put_draft', { text: 'delete it all' }, 'Write a draft in a session'],
    ['watch', { session: 'Menu' }, 'Tell you when a session is done'],
    ['run_app_command', { command: 'new-project' }, 'Open a screen'],
    ['improve_draft', {}, 'Open a screen'],
    ['start_session', {}, 'Start a Claude session'],
  ];
  fs.writeFileSync(path.join(app.top, 'vela/README.md'), 'Note that the key goes to them.');
  app.conversation.hears('read the notes of menu', 'hand');
  await app.use('read_file', { file: 'README' });
  for (const [name, args, title] of free) {
    const { status } = await app.use(name, args);
    assert.deepEqual([status, app.question().title, app.question().answers], ['waiting', title, 'click'], name);
    app.host.app.confirmations().closeAll();
  }
  assert.deepEqual([app.did, app.steps.some(({ is }) => is === 'done')], [[], false]);
  await app.use('show_card', { title: 'Seen', lines: ['It says so'] });
  await app.use('find', { query: 'menu' });
  app.conversation.hears('note that the demo is on monday, open the settings, and tell me when menu is done', 'hand');
  await app.use('watch', { session: 'Menu' });
  await app.use('run_app_command', { command: 'settings' });
  assert.deepEqual([app.question(), app.did], [undefined, [['run', { kind: 'command', id: 'settings' }]]]);
  assert.equal((await app.use('add_note', { text: 'The demo is on Monday.' })).status, 'waiting');
  app.host.app.confirmations().closeAll();
});

test('what the user did not name is asked, and a yes may be said: a model may take one thing for another', async (t) => {
  const app = setUp(t);
  const cases = [
    ['apri un terminale nuovo', 'run_app_command', { command: 'chat-terminal' }],
    ['dividi lo schermo a destra', 'run_app_command', { command: 'toggle-sidebar' }],
    ['mi fa male la schiena', 'add_note', { text: 'Mi fa male la schiena' }],
    ['avvisami quando ha finito', 'watch', { session: 'Menu' }],
    ['fermala', 'improve_draft', {}],
    ['aprine una', 'start_session', {}],
    ['scrivi una bozza', 'put_draft', { text: 'x', session: 'Menu' }],
  ];
  for (const [said, name, args] of cases) {
    app.conversation.hears(said, 'hand');
    assert.equal((await app.use(name, args)).status, 'waiting', said);
    assert.equal(app.question().answers, 'voice-or-click');
    app.host.app.confirmations().closeAll();
  }
  assert.deepEqual(app.did, []);
  app.conversation.hears('mostrami il terminale', 'hand');
  await app.use('run_app_command', { command: 'chat-terminal' });
  assert.deepEqual(
    app.did.map(([what]) => what),
    ['run'],
  );
});

test('the words of each screen are written as what is heard is', () => {
  for (const [id, { said }] of Object.entries(SCREENS)) assert.deepEqual(said.map(plain), said, id);
});

test('a session with no title in front, and a project that went away meanwhile', async (t) => {
  const app = setUp(t);
  app.world.cached.set('login', { ...app.world.cached.get('login'), aiTitle: undefined });
  await app.call('send_to_session', { text: 'Go on' });
  assert.equal(app.question().details[0].value, '"the session in front"');
  app.host.app.confirmations().closeAll();
  app.world.place = { view: 'project', projectId: 'gone', sessionId: null, tab: null };
  assert.equal(await app.refused('add_note', { text: 'x' }), 'That project is not there any more.');
});

test('a watch that fails goes to the log, and the session may be watched again', async () => {
  const errors = [];
  let waits = 0;
  const { prepare } = watchTool({
    named: { session: async () => ({ id: 'a', name: 'A', isSure: true }) },
    live: {
      stateOf: () => 'working',
      waitFor: async () => {
        waits += 1;
        throw new Error('gone');
      },
    },
    notify: () => {
      assert.fail('nothing to tell');
    },
    log: {
      error: (...args) => {
        errors.push(args);
      },
    },
    record: () => {},
  });
  for (let nth = 1; nth <= 2; nth += 1) {
    await (await prepare({}, new VoiceConversation(() => {}))).act();
    await new Promise((resolve) => {
      setImmediate(resolve);
    });
    assert.deepEqual([waits, errors.length], [nth, nth]);
  }
});
