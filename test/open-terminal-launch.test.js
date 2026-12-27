// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

// The two helpers open-terminal uses for `launch`, moved from main.js to
// app/open-terminal-launch.ts and run as written; the handler is in app/open-terminal.ts.
const main = fs.readFileSync(srcPaths.file('src/main/app/open-terminal.ts'), 'utf8');
const { createLaunchHelpers, optionsToStart } = require(srcPaths.file('src/main/app/open-terminal-launch.ts'));
const { continuations, createContinuations } = require(srcPaths.file('src/main/handoff/continuations.ts'));

function load({ recordFails = false, meta = {} } = {}) {
  const recorded = [];
  const errors = [];
  const context = {
    projects: {
      recordSessionLaunch: (...args) => {
        if (recordFails) throw new Error('database is locked');
        recorded.push(args);
        return true;
      },
    },
    log: { error: (...args) => errors.push(args) },
    getMeta: (id) => meta[id] || null,
  };
  Object.assign(
    context,
    createLaunchHelpers(() => context),
  );
  return { context, recorded, errors };
}

const LAUNCH = { launchedBy: 'parent', squadId: 'sq1', squadName: 'codex-1' };

test('a call from the window loses its launch, from a copy', () => {
  const { context } = load();
  const options = { model: 'opus', launch: LAUNCH };
  const clean = context.withoutWindowLaunch({ sender: {} }, options);
  assert.equal(Object.hasOwn(clean, 'launch'), false);
  assert.equal(clean.model, 'opus', 'the other options stay');
  assert.deepEqual(options.launch, LAUNCH, "the caller's object is left as it was");
  assert.notEqual(clean, options);
});

test('a call from the launcher, which has no event, keeps its launch', () => {
  const { context } = load();
  for (const event of [null, undefined]) {
    const options = { launch: LAUNCH };
    assert.equal(context.withoutWindowLaunch(event, options), options);
  }
});

test('where the user started a session from is kept as who started it, and a window cannot say it', () => {
  const { context, recorded } = load();
  const start = (id, options, extra = {}) => context.recordLaunchLink(id, { startFresh: true, isPlainTerminal: false, sessionOptions: options, ...extra });
  assert.deepEqual(context.withoutWindowLaunch({ sender: {} }, { model: 'opus', origin: 'phone' }), { model: 'opus' });
  assert.deepEqual(context.withoutWindowLaunch({ sender: {} }, { model: 'opus', renewTrust: true }), { model: 'opus' });
  start('window', context.withoutWindowLaunch({ sender: {} }, { origin: 'phone' }));
  start('phone', context.withoutWindowLaunch(null, { origin: 'phone' }));
  start('voice', { origin: 'voice' });
  start('child', { origin: 'phone', launch: LAUNCH });
  start('unknown', { origin: 'watch' });
  start('terminal', { origin: 'phone' }, { isPlainTerminal: true });
  assert.deepEqual(recorded, [
    ['phone', { launchedBy: 'user:phone' }],
    ['voice', { launchedBy: 'user:voice' }],
    ['child', LAUNCH],
  ]);
  assert.equal(context.launchedSessionError({ origin: 'phone' }), null, 'it starts as any session of the user');
});

test('options without a launch, or none at all, come back as they are', () => {
  const { context } = load();
  const options = { model: 'opus' };
  assert.equal(context.withoutWindowLaunch({ sender: {} }, options), options);
  assert.equal(context.withoutWindowLaunch({ sender: {} }, undefined), undefined);
  assert.equal(context.withoutWindowLaunch({ sender: {} }, null), null);
});

test('a window call is not recorded, a launcher call is, in a plain folder without a project too', () => {
  const { context, recorded } = load();
  const asWindow = context.withoutWindowLaunch({ sender: {} }, { launch: LAUNCH });
  context.recordLaunchLink('window-session', { startFresh: true, isPlainTerminal: false, sessionOptions: asWindow });
  assert.deepEqual(recorded, []);
  const asLauncher = context.withoutWindowLaunch(null, { launch: LAUNCH });
  assert.equal(asLauncher.projectId, undefined, 'no project is involved');
  context.recordLaunchLink('child', { startFresh: true, isPlainTerminal: false, sessionOptions: asLauncher });
  assert.deepEqual(JSON.parse(JSON.stringify(recorded)), [['child', LAUNCH]]);
});

test('a session that another one resumes is recorded too', () => {
  const { context, recorded } = load();
  context.recordLaunchLink('resumed', { startFresh: false, isPlainTerminal: false, sessionOptions: { launch: LAUNCH } });
  assert.deepEqual(recorded, [['resumed', LAUNCH]]);
});

test("a window's resume never sends a first prompt again; the launcher's does", () => {
  const options = { model: 'opus', initialPrompt: 'Fix it' };
  const start = (event, startFresh) => optionsToStart('s', options, { event, isNew: false, startFresh });
  assert.deepEqual(start({ sender: {} }, false), { model: 'opus' });
  assert.deepEqual(start(null, false), options);
  assert.deepEqual(start({ sender: {} }, true), options, 'it never wrote a transcript: it starts again with its prompt');
  assert.deepEqual(optionsToStart('s', { model: 'opus' }, { event: { sender: {} }, isNew: false, startFresh: false }), { model: 'opus' });
  assert.equal(optionsToStart('s', undefined, { event: {}, isNew: false, startFresh: false }), undefined);
  assert.equal(options.initialPrompt, 'Fix it', "the caller's object is left as it was");
});

test('nothing is recorded for a plain terminal or a session nobody asked for', () => {
  const { context, recorded } = load();
  context.recordLaunchLink('terminal', { startFresh: true, isPlainTerminal: true, sessionOptions: { type: 'terminal', launch: LAUNCH } });
  context.recordLaunchLink('plain', { startFresh: true, isPlainTerminal: false, sessionOptions: { model: 'opus' } });
  context.recordLaunchLink('none', { startFresh: true, isPlainTerminal: false, sessionOptions: undefined });
  assert.deepEqual(recorded, []);
});

test('an error while recording is logged and does not stop the session', () => {
  const { context, errors } = load({ recordFails: true });
  assert.doesNotThrow(() => context.recordLaunchLink('child', { startFresh: true, isPlainTerminal: false, sessionOptions: { launch: LAUNCH } }));
  assert.equal(errors.length, 1);
  assert.match(errors[0][0], /could not record the launch/);
});

test('what a new session continues is told once it has started, with the options it was started with', (t) => {
  const started = [];
  continuations.keepWith((id, options) => {
    started.push([id, options.continueFrom]);
  });
  t.after(() => continuations.keepWith(() => {}));
  const { context } = load();
  context.recordLaunchLink('new', { startFresh: true, isPlainTerminal: false, sessionOptions: { continueFrom: 'old' } });
  context.recordLaunchLink('none', { startFresh: true, isPlainTerminal: false, sessionOptions: undefined });
  context.recordLaunchLink('resumed', { startFresh: false, isPlainTerminal: false, sessionOptions: { continueFrom: 'old' } });
  context.recordLaunchLink('terminal', { startFresh: true, isPlainTerminal: true, sessionOptions: { continueFrom: 'old' } });
  assert.deepEqual(started, [
    ['new', 'old'],
    ['none', undefined],
  ]);
});

test('a link that could not be kept is logged, and the session goes on', (t) => {
  const logged = t.mock.method(console, 'error', () => {});
  continuations.keepWith(() => {
    throw new Error('database is locked');
  });
  t.after(() => continuations.keepWith(() => {}));
  const { context } = load();
  assert.doesNotThrow(() => context.recordLaunchLink('new', { startFresh: true, isPlainTerminal: false, sessionOptions: { continueFrom: 'old' } }));
  assert.deepEqual(logged.mock.calls[0].arguments.slice(1), ['database is locked']);
});

// A fork is filed under the id it is started with, in its source's project and track.

test("a fork of a project session gets its source's project and track, from a copy", () => {
  const { context } = load({ meta: { src: { projectId: 'p1', trackId: 't1' }, loose: { projectId: null } } });
  const options = { forkFrom: 'src', model: 'opus' };
  const forked = context.withForkProject(options, false);
  assert.deepEqual(JSON.parse(JSON.stringify(forked)), { forkFrom: 'src', model: 'opus', projectId: 'p1', trackId: 't1' });
  assert.deepEqual(options, { forkFrom: 'src', model: 'opus' }, "the caller's object is left as it was");
  assert.equal(context.withForkProject({ forkFrom: 'src', projectId: 'mine', trackId: null }, false).projectId, 'mine', 'a project given wins');
  const noTrack = load({ meta: { src: { projectId: 'p1' } } }).context.withForkProject({ forkFrom: 'src' }, false);
  assert.equal(noTrack.trackId, null);
  const plain = { forkFrom: 'loose' };
  assert.equal(context.withForkProject(plain, false), plain, 'a source outside any project changes nothing');
  assert.equal(context.withForkProject({ forkFrom: 'src' }, true).projectId, undefined, 'not for a plain terminal');
  const notFork = { model: 'opus' };
  assert.equal(context.withForkProject(notFork, false), notFork);
  assert.equal(context.withForkProject(undefined, false), undefined);
});

// The handler has to use them: the window's launch is dropped before anything
// reads the options, and the link is recorded once the session is running.
test("open-terminal drops the window's launch first and records the link after the session starts", () => {
  const read = (name) => fs.readFileSync(srcPaths.file(`src/main/app/${name}.ts`), 'utf8');
  const open = main.slice(main.indexOf('async function openSession('));
  const strip = open.indexOf('const windowOptions = deps.withoutWindowLaunch(request.event, asked);');
  assert.ok(strip > 0);
  assert.ok(strip < open.indexOf('!deps.mainWindow'), 'before anything else');
  assert.ok(strip < open.indexOf('notStarted(request, windowOptions)'), 'before the options are read');
  const start = main.slice(main.indexOf('async function startSession('), main.indexOf('async function openSession('));
  assert.ok(start.indexOf('finishStart(launch, session, made, asked)') > start.indexOf('activeSessions.set(sessionId, session)'), 'after the session is registered');
  const session = read('open-terminal-session');
  // What the window asked for goes with the link; a launch asked with no options leaves those keys out.
  assert.ok(session.includes('linkLaunch(launch, sessionId, session, asked);'));
  assert.match(session, /deps\.recordLaunchLink\(sessionId, \{\s*startFresh,\s*isPlainTerminal,\s*engine: launchEngineOf\(session\.pty\),/);
  assert.match(session, /\.\.\.\(sessionOptions !== undefined && \{ sessionOptions }\),\s*\.\.\.\(asked !== undefined && \{ asked }\),/);
  for (const name of ['open-terminal', 'open-terminal-session']) assert.equal(read(name).includes('projects.recordSessionLaunch'), false, 'only through the helper');
  // The fork's project and track are settled before the launch assignment is recorded under the id the session runs with.
  const options = read('open-terminal-options');
  const filing = options.indexOf('const sessionOptions = deps.withForkProject(optionsToStart(sessionId, windowOptions, { event, isNew, startFresh }), isPlainTerminal);');
  assert.ok(filing > options.indexOf('const startFresh = deps.shouldStartFresh('), 'the launch kept is taken by a start that is new in place of a resume, with its fork project settled after');
  assert.ok(session.includes('projects.recordLaunchAssignment(sessionId, sessionOptions)'));
});

test('a start told of before anyone keeps the links is no failure, and one with no options is kept as empty', () => {
  const own = createContinuations();
  assert.doesNotThrow(() => own.started('early', { continueFrom: 'old' }));
  const kept = [];
  own.keepWith((id, options) => {
    kept.push([id, options]);
  });
  own.started('new', null);
  assert.deepEqual(kept, [['new', {}]]);
});
