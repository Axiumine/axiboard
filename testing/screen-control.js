// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
// A step of an approved plan that uses a screen that is made up, for the tests
// of src/main/screen-control: windows to look at, hands that write down what
// they did, and whoever thinks as a list of answers. Time goes on only when
// something sleeps, or when a test says so.
const assert = require('node:assert/strict');
const srcPaths = require('./paths');
const { resolve, settled, step } = require('./reasoning');
const { pictureOf, pictureWith, windowOf } = require('./screen-fakes');

/** @type {typeof import('../src/main/screen-control/control')} */
const { StepControl } = require(srcPaths.file('src/main/screen-control/control'));
/** @type {typeof import('../src/main/manage/plan-proposals')} */
const { PlanProposals } = require(srcPaths.file('src/main/manage/plan-proposals'));
/** @type {typeof import('../src/main/manage/plan-content')} */
const { planContent } = require(srcPaths.file('src/main/manage/plan-content'));
/** @type {typeof import('../src/main/screen/names')} */
const { isNamed } = require(srcPaths.file('src/main/screen/names'));
/** @type {typeof import('../src/main/session-control-messages')} */
const { Refusal } = require(srcPaths.file('session-control-messages'));

/** @typedef {import('../src/main/screen-control/control').StepControlDeps} Deps */
/** @typedef {import('../src/main/hands/hands').Hands} Hands */
/** @typedef {import('../src/main/hands/hands').Thing} Thing */
/** @typedef {import('../src/main/hands/acts').HandAct} HandAct */
/** @typedef {import('../src/main/hands/native').Target} Target */
/** @typedef {['begin', import('../src/main/hands/hands').Permit] | ['raise', string] | ['act', HandAct, import('../src/main/hands/performer').On] | ['end' | 'stop']} Did what the hands were told */
/** @typedef {import('../src/main/hands/performer').Done} Done */
/** @typedef {import('../src/main/screen/eyes').SeenWindow} SeenWindow */
/** @typedef {import('../src/main/screen/coordinates').Point} Point */
/** @typedef {SeenWindow & Pick<Target, 'isMenu' | 'of'>} OnTheScreen a window, or a menu, which only the hands see */
/** @typedef {Awaited<ReturnType<Deps['thinker']['ask']>>} Answer */
/** @typedef {Parameters<Deps['thinker']['ask']>} Asked */

/** @type {ReturnType<Deps['who']>} */
const LOCAL = { provider: 'local', model: 'qwen', effort: '' };
/** @type {ReturnType<Deps['who']>} */
const CLAUDE = { provider: 'claude', model: '', effort: '' };
/** What whoever thinks answers: a click in the middle of the window, unless it is said otherwise. A text goes where the keyboard is. */
const next = (/** @type {Record<string, unknown>} */ more = {}) => JSON.stringify({ see: 'A sheet.', done: false, found: true, act: 'click', target: 'Save', ...(more.act === 'type' ? { x: 0, y: 0 } : { x: 500, y: 500 }), toX: 0, toY: 0, by: 0, text: '', keys: '', app: '', ...more });
const DONE = next({ done: true });
const typed = next({ act: 'type', target: 'the cell B2', text: '42' });

/** Goes on until it is so, as when it waits for a pause to end. @param {() => boolean} isSo */
async function until(isSo) {
  for (const end = performance.now() + 60_000; !isSo() && performance.now() < end;) await settled();
  assert.ok(isSo());
}

/** What is awaited, or the end of it when the signal says so, as whoever thinks ends then. @param {unknown} waited @param {AbortSignal | null} signal */
const orAborted = (waited, signal) =>
  signal
    ? Promise.race([
        waited,
        new Promise((_, fail) => {
          signal.addEventListener(
            'abort',
            () => {
              fail(new Refusal('This call was cancelled.'));
            },
            { once: true },
          );
        }),
      ])
    : waited;

/** What a test changes as it goes on, and what it reads afterwards. */
function newWorld(/** @type {{ who: ReturnType<Deps['who']>; windows: OnTheScreen[] }} */ { who, windows }) {
  return {
    who,
    windows,
    isOn: true,
    mayPressAll: false,
    isSeen: true,
    now: 1000,
    wall: 1_000_000,
    code: /** @type {string | null} */ (null),
    minutes: 15,
    asked: /** @type {(Asked[0] & { asking: Asked[1] })[]} */ ([]),
    looked: /** @type {string[]} */ ([]),
    did: /** @type {Did[]} */ ([]),
    recorded: /** @type {[number, Parameters<Deps['record']>[1]][]} */ ([]),
    allowed: /** @type {Parameters<Deps['allow']>[0][]} */ ([]),
    told: 0,
    room: /** @type {(readonly Point[])[]} */ ([]),
    sleeps: 0,
    wondered: /** @type {(Point | null)[]} */ ([]),
    running: /** @type {(string | null)[]} */ ([]),
    /** What the system says is under a point, or has the keyboard, where it says anything. */
    thing: /** @type {Thing | null | ((at: Point | null) => Thing | null)} */ ({ name: 'B2', role: 'cell', isPassword: false }),
    /** How often the clipboard changed; null where nobody can tell. A copy changes it by `copies`. */
    clipboard: /** @type {number | null} */ (5),
    copies: 1,
    /** What the user answers. @type {Deps['allow']} */
    say: () => Promise.resolve(),
    /** What an act comes to. @type {(act: HandAct) => Done} */
    act: () => ({ done: true }),
    /** What happens as somebody sleeps, thinks or acts. @type {(ms: number) => unknown} */
    onSleep: () => {},
    onThink: /** @type {(time: number) => unknown} */ (() => {}),
    onAct: /** @type {(act: HandAct) => unknown} */ (() => {}),
    /** What the picture shows: another letter is another picture. */
    shows: /** @type {string | ((of: Parameters<ReturnType<typeof pictureOf>['encode']>[0]) => string)} */ ('a'),
    /** All of the window looks the same, but for what `shows` says of a part. */
    isBlank: false,
    /** No picture comes any more. */
    isStuck: false,
    /** Whoever thinks does not hear that it was cancelled. */
    isDeaf: false,
    /** A window in front of the others, which goes behind when another is brought up unless `raises` is false. */
    front: /** @type {OnTheScreen | null} */ (null),
    raises: true,
    /** Where the window shows files, what of it is under a point or has the keys. */
    files: /** @type {Target['files']} */ (undefined),
    /** The id a Mac gives the program, and what its keys are for goes by. */
    program: /** @type {string | undefined} */ (undefined),
    /** The keys Axiboard itself answers in any program, as the user has them now. */
    shortcuts: /** @type {string[]} */ ([]),
    /** The window a picture is of, and what the yes is asked for, when it is not what was wanted. */
    gives: /** @type {SeenWindow | null | undefined} */ (undefined),
    wanted: /** @type {Parameters<Parameters<Deps['sights']['shoot']>[0]['allow']>[0] | null} */ (null),
    /** The act that is being done ends here, with how far it came, as when the hands are told to end. */
    ends: /** @type {((how: Done) => void) | null} */ (null),
    /** How far an act came that is ended. */
    came: /** @type {number | null} */ (null),
  };
}
/** @typedef {ReturnType<typeof newWorld>} World */

/** What only some systems can say. @param {World} world @returns {Pick<Hands, 'whatIs'>} */
const knowledgeOf = (world) => ({
  whatIs: async (at) => {
    world.wondered.push(at);
    return typeof world.thing === 'function' ? world.thing(at) : world.thing;
  },
});

/** Hands that only write down what they are told. @param {World} world @param {boolean} knows @returns {Hands} */
function handsOf(world, knows) {
  /** @param {OnTheScreen | undefined} window @returns {Target | null} */
  const targetOf = (window) => (window ? { id: window.id, app: window.app, title: window.title, pid: 42, ...(window.isMenu && { isMenu: true }), ...(window.of && { of: window.of }), ...(world.files && { files: world.files }), ...(world.program && { program: world.program }) } : null);
  const isAt =
    (/** @type {Point} */ at) =>
    (/** @type {OnTheScreen} */ { area }) =>
      at.x >= area.x && at.y >= area.y && at.x < area.x + area.width && at.y < area.y + area.height;
  return {
    begin: async (permit) => {
      world.did.push(['begin', permit]);
    },
    end: () => {
      world.did.push(['end']);
      world.ends?.({ done: false, why: 'stopped', did: world.came });
    },
    stop: () => {
      world.did.push(['stop']);
    },
    under: async (at) => targetOf(world.front ?? world.windows.find(isAt(at))),
    front: async () => targetOf(world.front ?? world.windows[0]),
    clipboardCount: async () => (knows ? world.clipboard : null),
    ...(knows && knowledgeOf(world)),
    raise: async (id) => {
      world.did.push(['raise', id]);
      if (world.raises) world.front = null;
    },
    act: async (act, on) => {
      world.did.push(['act', act, on]);
      if (act.act === 'keys' && 'cx'.includes(act.keys.key) && world.clipboard !== null) world.clipboard += world.copies;
      /** @type {Promise<Done>} */
      const ended = new Promise((end) => {
        world.ends = end;
      });
      return Promise.race([ended, Promise.resolve(world.onAct(act)).then(() => world.act(act))]).finally(() => {
        world.ends = null;
      });
    },
  };
}

/** @param {World} world @returns {Deps['sights']} */
function sightsOf(world) {
  return {
    async shoot(looker, app, signal) {
      world.looked.push(app);
      // On a Mac the user unlocks the mouse and the keyboard apart, which only one that says this has done.
      if (!looker.acts) throw new Error('It uses the mouse and the keyboard, and did not say so.');
      if (world.isStuck) await new Promise(() => {});
      const window = world.windows.find((each) => isNamed(each.app, app));
      if (!window) throw new Refusal(`No window of "${app}" is on the screen.`);
      await looker.allow(world.wanted ?? { kind: 'app', app: window.app }, { signal, code: world.code });
      const picture = pictureOf(1600, 1200);
      const { shows } = world;
      const part = { x: 0, y: 0, width: 1600, height: 1200 };
      return {
        id: 'shot',
        sessionId: looker.id,
        takenAt: 0,
        place: window.area,
        area: window.area,
        part,
        image: part,
        window: world.gives === undefined ? window : world.gives,
        wanted: { kind: 'app', app: window.app },
        picture: pictureWith(picture.size, (of, size) => Buffer.concat([picture.encode(world.isBlank ? { ...of, x: 0, y: 0 } : of, size), Buffer.from(typeof shows === 'function' ? shows(of) : shows)])),
      };
    },
  };
}

/**
 * `answers`: one for each time it is asked; then the step is done. `knows`: the system says what is under a point, and how
 * often the clipboard changed. Few do.
 * @param {{ apps?: string[]; text?: string; does?: string[]; who?: ReturnType<Deps['who']>; windows?: OnTheScreen[]; answers?: Answer[]; hands?: boolean; knows?: boolean }} [options]
 */
function controlled({ apps = ['Numbers'], text = 'Scrivi il totale nella tabella', does = ['adds'], who = LOCAL, windows = [windowOf({ app: 'Numbers', title: 'Budget' })], answers = [], hands: hasHands = true, knows = false } = {}) {
  const world = newWorld({ who, windows });
  const pass = (/** @type {number} */ ms) => {
    world.now += ms;
    world.wall += ms;
  };
  const plans = new PlanProposals({
    changed: () => {
      control.follow();
    },
  });
  const control = new StepControl({
    plans,
    sights: sightsOf(world),
    hands: hasHands ? handsOf(world, knows) : null,
    who: () => world.who,
    whyNotTo: () => '',
    isOn: () => world.isOn,
    mayPressAll: () => world.mayPressAll,
    isShortcut: (keys) => world.shortcuts.includes([...keys.with, keys.key].join('+')),
    changed: () => {
      world.told++;
    },
    minutes: async () => world.minutes,
    running: () => {
      world.running.push(control.key);
    },
    allowed: () => {
      world.running.push('allowed');
    },
    sign: {
      isSeen: async () => world.isSeen,
      makeRoom: (places) => {
        world.room.push(places);
      },
    },
    thinker: {
      ask: async (question, asking) => {
        world.asked.push({ ...question, asking });
        asking.sent(question.user);
        await orAborted(world.onThink(world.asked.length), world.isDeaf ? null : asking.signal);
        return answers.shift() ?? DONE;
      },
    },
    allow: (what, signal) => {
      world.allowed.push(what);
      return world.say(what, signal);
    },
    record: (approved, done) => {
      world.recorded.push([approved.place, done]);
    },
    clock: { steady: () => world.now, wall: () => world.wall },
    sleep: async (ms) => {
      world.sleeps++;
      pass(ms);
      await world.onSleep(ms);
    },
  });
  const plan = plans.propose(planContent({ goal: 'Il bilancio torna', steps: [step({ text, does, apps }), step()] }, resolve), 'click');
  plans.inSight(plan, 1, true);
  plans.approve(plan, 'do-it');
  const ending = new AbortController();
  const approved = plans.begin(plan, 'step-1');
  /** How it ended: '' when the step is done, or why it is not. */
  const run = () =>
    control.carryOut(approved, ending.signal).catch((/** @type {unknown} */ err) => {
      if (err instanceof Refusal) return `refused: ${err.message}`;
      throw err;
    });
  const stop = () => {
    plans.stop();
    ending.abort();
  };
  const acts = () => world.did.flatMap((did) => (did[0] === 'act' ? [did[1]] : []));
  return Object.assign(world, { plans, control, run, stop, pass, acts, approved, ending });
}

/** Where the system says what is there: a click on something with a harmless name is just done. @param {Parameters<typeof controlled>[0]} [options] */
const knowing = (options) => controlled({ ...options, knows: true });

/** Runs until it asks about an act, or to its end. @param {ReturnType<typeof controlled>} world */
async function asksAbout(world) {
  const ended = world.run();
  let end = /** @type {string | null} */ (null);
  void ended.then((why) => {
    end = why;
  });
  await until(() => end !== null || world.control.now()?.why === 'sure');
  return { ended, end, asks: world.control.now()?.asks ?? null };
}

/** The user's click on what it asks about, once they had the time to read it. @param {ReturnType<typeof controlled>} world */
function sayDoIt(world) {
  world.pass(600);
  world.control.doIt();
}

module.exports = { asksAbout, CLAUDE, controlled, DONE, knowing, LOCAL, next, sayDoIt, typed, until };
