// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
// Characterization of where a session's terminal goes (and what happens around
// the move) while the views hand it from one host to another, on the code as
// it is today: overview cards, overview dock panes, grid cards and tile panes.
// A later change routes these moves through a TerminalRegistry; this file pins
// the elements, the WebGL budget calls, the fits and the focus so the change
// can be checked against it. The page and its stand-ins are the overview
// golden page (testing/golden/r18a/overview-page.js).
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const golden = require('../testing/golden');
const { loadOverviewPage } = require('../testing/golden/r18a/overview-page');

const skip = golden.missingDeps(['jsdom']) || false;
const N = 4;

/** The page's WebGL budget: the real one, with fake addons and an observer that records its callbacks. */
function makeBudget(page) {
  const { createGpuBudget } = require('../src/renderer/terminal/terminal-gpu.ts');
  const stats = { made: 0, disposed: 0, calls: [] };
  const observers = new Map();
  const budget = createGpuBudget({
    makeAddon: () => {
      stats.made++;
      return {
        onContextLoss() {},
        dispose() {
          stats.disposed++;
        },
      };
    },
    observe: (element, cb) => {
      observers.set(element, cb);
      return () => observers.delete(element);
    },
  });
  const recorded = {};
  for (const name of ['register', 'unregister', 'touch', 'rekey', 'hold']) {
    recorded[name] = (id, ...rest) => {
      stats.calls.push(`${name} ${page.short(id)}`);
      return budget[name](id, ...rest);
    };
  }
  recorded.active = () => budget.active();
  return { budget: recorded, stats, observers, live: () => stats.made - stats.disposed };
}

/** Plays every move once, recording after each step what the checks need. */
async function play() {
  const page = await loadOverviewPage(golden, {
    sessions: N,
    state: () => 'running',
    // What the grid reads from the page besides the overview's stand-ins.
    extra: {
      shortProjectPath: (p) =>
        String(p || '')
          .split('/')
          .pop(),
      sortedOrder: [],
    },
  });
  const { w, doc, env, ids, short, terminals } = page;
  const entries = ids.map((id) => w.openSessions.get(id));
  const elements = entries.map((e) => e.element);
  const textareas = elements.map((e) => e.querySelector('textarea'));

  const gpu = makeBudget(page);
  w.terminalGpu = gpu.budget;
  ids.forEach((id, i) => {
    gpu.budget.register(id, { loadAddon() {} }, elements[i]);
    gpu.observers.get(elements[i])(true);
  });
  gpu.stats.calls.length = 0;

  const steps = [];
  const describeActive = () => {
    const active = doc.activeElement;
    const i = textareas.indexOf(active);
    if (active === doc.body) return 'body';
    return i >= 0 ? `textarea S${i + 1}` : `${active.tagName.toLowerCase()} other`;
  };
  const fitsOf = (lines) => lines.filter((l) => /^(fitAndScroll|safeFit) /.test(l));
  const record = async (name, move) => {
    textareas[0].focus();
    page.log.splice(0);
    gpu.stats.calls.length = 0;
    env.fake.take();
    move();
    const activeNow = describeActive();
    await env.tick(100);
    const moveLog = page.log.splice(0);
    const gpuCalls = gpu.stats.calls.splice(0);
    env.fake.take();
    // Idle: no size change, only time passes (jsdom's ResizeObserver never fires by itself, so this pins the
    // timers and frames the views leave running: the tile dots, the overview refresh).
    for (let i = 0; i < 4; i++) await env.tick(1500);
    const idleLog = page.log.splice(0);
    const idleApi = env.fake.take();
    steps.push({
      name,
      containers: [...doc.querySelectorAll('.terminal-container')],
      textareas: elements.map((e) => [...e.querySelectorAll('textarea')]),
      where: terminals(),
      fits: fitsOf(moveLog),
      focusLog: moveLog.filter((l) => l.startsWith('focus ')),
      idleFits: fitsOf(idleLog),
      idleApi: idleApi.filter((c) => /resize/i.test(c.method)).map((c) => c.method),
      gpu: { live: gpu.live(), active: gpu.budget.active().map(short), calls: gpuCalls },
      activeNow,
      activeSettled: describeActive(),
    });
  };

  const live0 = gpu.live();
  const initial = { containers: [...doc.querySelectorAll('.terminal-container')], where: terminals(), live: live0, active: gpu.budget.active().map(short) };

  await record('overview open', () => w.openSessionOverview());
  await record('dock S1', () => w.dockInOverview(ids[0]));
  await record('undock S1', () => w.undockFromOverview(ids[0]));
  await record('overview close', () => {
    w.closeSessionOverview('page');
    // The overview leaves #terminal-area hidden (showSession shows it again in the app): the grid and the
    // tiles are shown with the area on screen, so it is shown here, after the move, and not part of it.
    w.terminalArea.style.display = '';
  });
  await record('grid wrap all', () => {
    w.gridViewActive = true;
    ids.forEach((id) => w.wrapInGridCard(id));
  });
  await record('grid unwrap', () => {
    w.gridViewActive = false;
    w.unwrapGridCards();
  });
  await record('tiles split S1 S2', () => {
    const tree = w.splitTile({ session: ids[0] }, ids[0], ids[1], { direction: 'auto' });
    w.tileStore().set('layout-test', tree, 'main');
    w.syncTileLayout(ids[0]);
  });
  await record('tiles unmounted', () => w.unmountTileView());
  page.env.close();
  return { elements, textareas, steps, initial, gpu };
}

let run;
before(async () => {
  if (!skip) run = await play();
});

const STEPS = ['overview open', 'dock S1', 'undock S1', 'overview close', 'grid wrap all', 'grid unwrap', 'tiles split S1 S2', 'tiles unmounted'];
const IN_TERMINALS = { S1: 'terminals []', S2: 'terminals []', S3: 'terminals []', S4: 'terminals []' };
/** Where each terminal is after each step, with its classes (the stale tile-mode on S1 is what the code leaves today). */
const WHERE = {
  'overview open': { S1: 'card S1 [ov-mode]', S2: 'card S2 [ov-mode]', S3: 'card S3 [ov-mode]', S4: 'card S4 [ov-mode]' },
  'dock S1': { S1: 'div.tile-pane-body [tile-mode]', S2: 'card S2 [ov-mode]', S3: 'card S3 [ov-mode]', S4: 'card S4 [ov-mode]' },
  'undock S1': { S1: 'card S1 [ov-mode tile-mode]', S2: 'card S2 [ov-mode]', S3: 'card S3 [ov-mode]', S4: 'card S4 [ov-mode]' },
  'overview close': { ...IN_TERMINALS, S1: 'terminals [tile-mode]' },
  'grid wrap all': {
    S1: 'div.grid-card [grid-mode tile-mode visible]',
    S2: 'div.grid-card [grid-mode visible]',
    S3: 'div.grid-card [grid-mode visible]',
    S4: 'div.grid-card [grid-mode visible]',
  },
  'grid unwrap': { ...IN_TERMINALS, S1: 'terminals [tile-mode]' },
  'tiles split S1 S2': { S1: 'div.tile-pane-body [tile-mode]', S2: 'div.tile-pane-body [tile-mode]', S3: 'terminals []', S4: 'terminals []' },
  'tiles unmounted': IN_TERMINALS,
};
/** The fits the move itself caused (fitAndScroll / safeFit entries of the page log, after the frames ran). */
const FITS = {
  'overview open': ['fitAndScroll S1', 'fitAndScroll S2', 'fitAndScroll S3', 'fitAndScroll S4'],
  'dock S1': ['fitAndScroll S1'],
  'undock S1': ['fitAndScroll S1'],
};
/** Focus: document.activeElement right after the move, once the frames ran, and the page's `focus <id>` entries. */
const FOCUS = {
  'overview open': { now: 'body', settled: 'body', log: [] },
  'dock S1': { now: 'textarea S1', settled: 'textarea S1', log: ['focus S1'] },
  'undock S1': { now: 'textarea S1', settled: 'textarea S1', log: ['focus S1'] },
  'overview close': { now: 'body', settled: 'body', log: [] },
  'grid wrap all': { now: 'body', settled: 'body', log: [] },
  'grid unwrap': { now: 'body', settled: 'body', log: [] },
  'tiles split S1 S2': { now: 'textarea S1', settled: 'textarea S1', log: ['focus S1'] },
  'tiles unmounted': { now: 'body', settled: 'body', log: [] },
};

test('the moves play in the order the checks expect', { skip }, () => {
  assert.deepEqual(
    run.steps.map((s) => s.name),
    STEPS,
  );
});

test('no new terminal, same elements: 4 containers, the same objects, each with its own textarea', { skip }, () => {
  const { elements, textareas, steps, initial } = run;
  assert.equal(initial.containers.length, N);
  assert.deepEqual(initial.where, IN_TERMINALS);
  for (const step of steps) {
    assert.equal(step.containers.length, N, `${step.name}: containers in the document`);
    for (const element of elements) assert.ok(step.containers.includes(element), `${step.name}: the same element objects`);
    elements.forEach((_, i) => {
      assert.equal(step.textareas[i].length, 1, `${step.name}: one textarea in terminal ${i + 1}`);
      assert.equal(step.textareas[i][0], textareas[i], `${step.name}: the original textarea of terminal ${i + 1}`);
    });
    assert.deepEqual(step.where, WHERE[step.name], `${step.name}: where each is`);
  }
});

test('WebGL contexts unchanged: 4 live, the same 4 active, and the exact budget calls the moves make', { skip }, () => {
  const { steps, initial, gpu } = run;
  assert.equal(initial.live, N);
  assert.deepEqual(initial.active, ['S1', 'S2', 'S3', 'S4']);
  for (const step of steps) {
    assert.equal(step.gpu.live, N, `${step.name}: live contexts (made minus disposed)`);
    assert.deepEqual(step.gpu.active, ['S1', 'S2', 'S3', 'S4'], `${step.name}: terminalGpu.active()`);
    // Only syncTileLayout talks to the budget (touch of the focused pane's session); no register, unregister, hold or rekey.
    assert.deepEqual(step.gpu.calls, step.name === 'tiles split S1 S2' ? ['touch S1'] : [], `${step.name}: budget calls`);
  }
  assert.deepEqual({ made: gpu.stats.made, disposed: gpu.stats.disposed }, { made: N, disposed: 0 });
});

test('no resize sends while idle: nothing after the frames, and the fits a move causes are pinned', { skip }, () => {
  for (const step of run.steps) {
    assert.deepEqual(step.fits, FITS[step.name] || [], `${step.name}: fits the move caused`);
    assert.deepEqual(step.idleFits, [], `${step.name}: fitAndScroll / safeFit while idle`);
    assert.deepEqual(step.idleApi, [], `${step.name}: window.api resize calls while idle`);
  }
  // Only the overview cards and the dock refit; the grid, the tiles and the way out of the overview do not.
  assert.deepEqual(
    run.steps.filter((s) => s.fits.length).map((s) => s.name),
    ['overview open', 'dock S1', 'undock S1'],
  );
});

test('focus after a move: S1 focused before each move; where the keys are after it', { skip }, () => {
  for (const step of run.steps) {
    const expected = FOCUS[step.name];
    assert.equal(step.activeNow, expected.now, `${step.name}: activeElement right after the move`);
    assert.equal(step.activeSettled, expected.settled, `${step.name}: activeElement after the frames`);
    assert.deepEqual(step.focusLog, expected.log, `${step.name}: focus entries of the page log`);
  }
});
