// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
// The tools of the voice's model over a world with projects on the disk and
// plans that change: the search, the questions, the log of changes and the undo
// are the real ones. What starts, stops or writes to a session is only noted.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const srcPaths = require('./paths');
const { addSession, createManageApp, createWorld } = require('./manage-app');
const { makeMemoryPlanDb } = require('./memory-plan-db');

/** @type {typeof import('../src/main/plan-store')} */
const { createPlanStore } = require(srcPaths.file('src/main/plan-store'));

/** @type {typeof import('../src/main/voice/at-once')} */
const { AtOnce } = require(srcPaths.file('src/main/voice/at-once'));
/** @type {typeof import('../src/main/voice/find')} */
const { Finder } = require(srcPaths.file('src/main/voice/find'));
/** @type {typeof import('../src/main/voice/permissions')} */
const { Permissions } = require(srcPaths.file('src/main/voice/permissions'));
/** @type {typeof import('../src/common/voice-choices')} */
const { voiceChoices } = require(srcPaths.file('src/common/voice-choices'));
/** @type {typeof import('../src/main/voice/voice-control')} */
const { VoiceControl } = require(srcPaths.file('src/main/voice/voice-control'));
/** @type {typeof import('../src/main/voice/voice-sessions')} */
const { VoiceSessions } = require(srcPaths.file('src/main/voice/voice-sessions'));
/** @type {typeof import('../src/main/voice/tools/all')} */
const { createVoiceTools } = require(srcPaths.file('src/main/voice/tools/all'));
/** @type {typeof import('../src/main/manage/plan-proposals')} */
const { PlanProposals } = require(srcPaths.file('src/main/manage/plan-proposals'));

/** @typedef {import('../src/main/voice/tools/kit').Step} Step */
/** @typedef {import('./manage-world').World} World */

/** The files of Vela. */
const FILES = ['README.md', 'src/index.ts', 'src/parser.ts', 'test/parser.test.ts', '.env', 'local.sh', 'logo.png', 'outside.txt', 'gone.md'];

/** The plan of Vela: two open phases, the first with items, one that is done, and two todos. */
const PLAN = [
  { op: 'add_phase', ref: 'login', text: 'Phase 1: Login' },
  { op: 'add_item', phase: 'login', text: 'Draw the form', done: true },
  { op: 'add_item', phase: 'login', text: 'Check the password' },
  { op: 'add_phase', text: 'Phase 2: Payments' },
  { op: 'add_phase', text: 'Setup', done: true },
  { op: 'add_todo', text: 'Choose the logo' },
  { op: 'add_todo', text: 'Ask for the texts' },
];

/** The plans as the app keeps them (projects.ts planTools), on a database in memory. */
function plansOnDisk(/** @type {Record<string, Record<string, unknown>[]>} */ seeds = { vela: PLAN }) {
  const store = createPlanStore({ db: makeMemoryPlanDb() });
  for (const [id, ops] of Object.entries(seeds)) store.applyOps(id, /** @type {import('../src/main/plan-store').PlanOp[]} */ (ops), null);
  return {
    read: (/** @type {string} */ id) => {
      const {
        plan: { phases },
        todos,
      } = store.snapshot(id);
      return { ok: /** @type {true} */ (true), phases, todos };
    },
    applyOps: (/** @type {string} */ id, /** @type {Record<string, unknown>[]} */ ops, /** @type {string | null} */ by) => store.applyOps(id, /** @type {import('../src/main/plan-store').PlanOp[]} */ (ops), by),
  };
}

/** @typedef {{ projects: string[]; sessions: [id: string, project: string, title: string, live: object | null][] }} Given */
/** @type {Given} */
const VELA = {
  projects: ['Vela', 'Bosco'],
  sessions: [
    ['login', 'vela', 'Login page', {}],
    ['menu', 'vela', 'Menu', { busy: true }],
    ['tests', 'vela', 'Login tests', null],
    ['trees', 'bosco', 'Trees', {}],
  ],
};

/** Projects, Vela and Bosco if none are given, each with its folder on the disk; the user is in the first, with "login" in front. */
function worldOnDisk(/** @type {import('node:test').TestContext} */ t, { projects: names, sessions } = VELA) {
  const top = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-voice-tools-')));
  t.after(() => {
    fs.rmSync(top, { recursive: true, force: true });
  });
  const world = createWorld({ permissionMode: null });
  world.rows.clear();
  world.live.clear();
  const projects = names.map((name) => ({ id: name.toLowerCase(), name, root: path.join(top, name.toLowerCase()), status: 'active' }));
  for (const { root } of projects) fs.mkdirSync(path.join(root, 'src'), { recursive: true });
  Object.assign(world, { projects, folders: {}, tracks: {}, place: { view: 'session', projectId: projects[0]?.id ?? null, sessionId: 'login', tab: null } });
  for (const [id, project, title, live] of sessions) addSession(world, id, { project, title, live, folder: path.join(top, project) });
  return { world, top };
}

/**
 * `putInSession`, `run`, `sendNow`: what the app answers to a draft, a command and a message; `inTheWay`: what a terminal has where a message goes; `files`: those of a project, by its id.
 * @param {{ world: World; put?: import('../src/main/listening/in-session').PutDone; ran?: import('../src/main/app/app-commands').AppCommandAnswer; sent?: import('../src/main/send-now').SentNow; cannot?: 'not-ready' | 'has-draft' | null; inTheWay?: import('../src/main/listening/in-session').InTheWay | null; plans?: ReturnType<typeof plansOnDisk>; files?: Record<string, string[]> }} given
 */
function createToolsApp({ world, put = { ok: true }, ran = { outcome: 'done' }, sent = 'sent', cannot = null, inTheWay = null, plans = plansOnDisk(), files = { vela: FILES } }) {
  const did = /** @type {[string, ...unknown[]][]} */ ([]);
  const app = createManageApp(world, {
    plans,
    notify: (id, { title, body }) => {
      did.push(['notify', id, title, body]);
      return { id: 1 };
    },
  });
  const {
    host,
    control: { shared },
  } = app;
  const answers = { put, ran, sent, cannot, inTheWay };
  /** What the user lets the voice do with no question, as it is saved. */
  const allowed = /** @type {Record<string, boolean>} */ ({});
  const log = {
    info() {},
    error: (/** @type {unknown[]} */ ...args) => {
      world.errors.push(args);
    },
  };
  const proposals = new PlanProposals({ changed: () => {} });
  const launcher = {
    launch: async (/** @type {Record<string, unknown>} */ spec) => {
      did.push(['launch', spec]);
      addSession(world, `new-${did.length}`, { live: { busy: true } });
      return { sessionId: `new-${did.length}` };
    },
  };
  const sessions = new VoiceSessions({ host, core: shared, launcher, changes: { sessionStarted() {} }, plans: proposals });
  const confirmations = () => host.app.confirmations();
  const finder = new Finder({
    projects: host.projects,
    plans: host.plans,
    isRunning: (id) => world.live.has(id),
    fileNames: async (folders) => folders.map((folder) => ({ folder, files: files[path.basename(folder)] ?? [] })),
  });
  const tools = createVoiceTools({
    sources: {
      host,
      core: {
        ...shared,
        stop: async (id) => {
          did.push(['stop', id]);
          world.live.delete(id);
          return undefined;
        },
      },
    },
    finder,
    sessions,
    inFront: async () => ({ projectId: world.place?.projectId ?? null, sessionId: world.place?.sessionId ?? null }),
    commands: {
      run: async (command) => {
        did.push(['run', command]);
        return answers.ran;
      },
    },
    putInSession: async (id, text) => {
      did.push(['put', id, text]);
      return answers.put;
    },
    inTheWay: async () => answers.inTheWay,
    delivery: {
      canSendNow: () => answers.cannot,
      sendNow: async (id, text) => {
        did.push(['send', id, text]);
        return answers.sent;
      },
    },
  });
  const control = new VoiceControl({
    confirmations,
    clickOnly: () => {
      confirmations().clickOnly('user:voice');
      proposals.clickOnly();
    },
    tools,
    sessions,
    plans: proposals,
    atOnce: new AtOnce(),
    permissions: new Permissions(() => voiceChoices(allowed).permissions),
    log,
  });
  const conversation = control.startConversation();
  const steps = /** @type {Step[]} */ ([]);
  /** A call, as the model makes it, with what the user was shown of it. */
  const call = (/** @type {string} */ name, /** @type {object} */ args = {}) => {
    steps.length = 0;
    return control.call(name, args, conversation, (step) => {
      steps.push(step);
    });
  };
  const question = () => confirmations().list()[0];
  /** The user says yes to the question that is open, and it is done. */
  const yes = async (/** @type {string} */ requestId) => {
    confirmations().answer(String(question()?.id), true);
    return control.stateOf(requestId, conversation, { seconds: 5 });
  };
  return { ...app, core: shared, world, plans, control, conversation, steps, call, question, yes, did, answers, allowed, tools, finder, changes: host.app.changes() };
}

module.exports = { FILES, createToolsApp, plansOnDisk, worldOnDisk };
