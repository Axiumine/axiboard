// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
// What is said to the voice, over the world of manage-app.js: the grammar, the
// search, the decisions and the sessions are the real ones. The commands of the
// app are only written down, and so are the sessions that start.
const srcPaths = require('./paths');
const { addSession, createWorld } = require('./manage-app');
const { createVoiceApp } = require('./voice-app');

/** @type {typeof import('../src/main/voice/at-once')} */
const { AtOnce } = require(srcPaths.file('src/main/voice/at-once'));
/** @type {typeof import('../src/main/voice/find')} */
const { Finder } = require(srcPaths.file('src/main/voice/find'));
/** @type {typeof import('../src/main/voice/immediate')} */
const { Immediate } = require(srcPaths.file('src/main/voice/immediate'));
/** @type {typeof import('../src/main/voice/thinking')} */
const { Thinking } = require(srcPaths.file('src/main/voice/thinking'));

/** @typedef {import('./manage-world').World} World */
/** @typedef {import('../src/main/app/app-commands').AppCommandAnswer} AppCommandAnswer */
/** @typedef {import('../src/common/shortcuts/app-commands').AppCommand} AppCommand */

/** The projects of voice-sentences.txt; the user is in the first. */
const GIRASOLE = [
  ['girasole', 'Girasole'],
  ['acme', 'Acme API'],
  ['mobile', 'Axiboard Mobile'],
  ['borsa', 'Borsa'],
].map(([id = '', name = '']) => ({ id, name, root: `/work/${id}` }));
const FILES = ['README.md', 'package.json', 'src/index.ts', 'src/voiceControl.ts', 'test/index.test.ts'];

function worldOf(/** @type {World['projects']} */ projects) {
  const world = createWorld({ permissionMode: null });
  world.rows.clear();
  world.live.clear();
  Object.assign(world, {
    projects,
    folders: {},
    place: { view: 'project', projectId: 'girasole', tab: 'overview' },
    plans: {
      girasole: {
        phases: [
          { id: 'h12', title: 'Phase 12: Pagamenti', done: false },
          { id: 'h13', title: 'Phase 13: Statistiche', done: false },
          { id: 'h1', title: 'Phase 1: Avvio', done: true },
        ],
        todos: [
          { id: 't1', text: 'Aggiorna il manuale', done: false },
          { id: 't2', text: 'Scegli il nome', done: true },
        ],
      },
    },
  });
  for (const [id, project, title] of [
    ['parser', 'girasole', 'Correggi il parser'],
    ['page', 'girasole', 'Login page'],
    ['login', 'acme', 'Login test'],
    ['notes', 'acme', 'Release notes'],
  ]) {
    addSession(world, String(id), { project, title, live: null });
  }
  return world;
}

/**
 * `answer`: what the window says to a command it is asked for. `lookedUp`: over when it is known where the user is. `ask`: the model, when there is one.
 * @param {{ projects?: World['projects']; world?: World; answer?: (command: AppCommand) => AppCommandAnswer | Promise<AppCommandAnswer>; lookedUp?: () => Promise<void>; ask?: (said: string, by: string, audience: import('../src/main/voice/thinking').Audience) => Promise<void>; voice?: Parameters<typeof createVoiceApp>[0] }} [given]
 */
function talkingTo({ projects = GIRASOLE, world = worldOf(projects), answer = () => ({ outcome: 'done' }), lookedUp = async () => {}, ask, voice: options = {} } = {}) {
  const app = createVoiceApp({ world, ...options });
  const { host, voice, confirmations } = app;
  const ran = /** @type {AppCommand[]} */ ([]);
  const told = /** @type {import('../src/common/ipc/voice-api').VoiceTurn[][]} */ ([]);
  const errors = /** @type {unknown[][]} */ ([]);
  const shown = { times: 0 };
  const noModel = () => {
    throw new Error('no model here');
  };
  const thinking = new Thinking({
    model: { isChosen: () => false, note: () => '', step: noModel, warm: noModel },
    control: voice.control,
    now: () => Date.now(),
    log: {
      error: (...args) => {
        errors.push(args);
      },
    },
  });
  const immediate = new Immediate({
    spoken: voice.spoken,
    sessions: voice.sessions,
    confirmations: () => confirmations,
    atOnce: new AtOnce(),
    permissions: voice.permissions,
    commands: {
      run: async (command) => {
        ran.push(command);
        return answer(command);
      },
    },
    finder: new Finder({
      projects: host.projects,
      plans: host.plans,
      isRunning: (id) => world.live.has(id),
      fileNames: async (folders) => folders.map((folder) => ({ folder, files: folder === '/work/girasole' ? FILES : [] })),
    }),
    thinking: {
      isReady: () => ask !== undefined,
      ask: async ({ text, by }, audience) => {
        await ask?.(text, by, audience);
      },
      send: (...args) => thinking.send(...args),
    },
    projectInFront: async () => {
      await lookedUp();
      return world.place?.projectId ?? null;
    },
    showWhatWaits: () => {
      shown.times++;
    },
    changed: (turns) => {
      told.push(turns);
    },
    byHand: (what) => `Press the microphone and say ${what}, or click`,
    log: {
      error: (...args) => {
        errors.push(args);
      },
    },
  });
  return {
    ...app,
    world,
    immediate,
    ran,
    told,
    errors,
    shown,
    /** @type {(said: string, by?: 'hand' | 'name', at?: number) => Promise<void>} */
    say: (said, by = 'hand', at = Date.now()) => immediate.said(said, at, by),
    /** The list of the last turn is on the screen, for as long as it takes to read it: the clock is the test's. */
    read: (/** @type {import('node:test').TestContext} */ t) => {
      for (let time = 0; time < 5; time++) {
        immediate.listInSight(immediate.turns().at(-1)?.id ?? 0, 1, true);
        t.mock.timers.tick(250);
      }
    },
    /** The last thing said, and what came of it. */
    turn: () => /** @type {import('../src/common/ipc/voice-api').VoiceTurn} */ (immediate.turns().at(-1)),
  };
}

module.exports = { FILES, GIRASOLE, talkingTo, worldOf };
