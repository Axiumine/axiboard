// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// A plan the user is guided through, and "show me where" on a screen that is
// made up, for the tests of src/main/show-where: the plan, the looks and what
// keeps a drawing where it may be are the app's own; the windows, who thinks
// and what is drawn on are not.
const assert = require('node:assert/strict');
const srcPaths = require('./paths');
const { resolve, settled, step } = require('./reasoning');
const { lookingWorld } = require('./screen-looks');
const { pictureOf, pictureWith, windowOf } = require('./screen-fakes');

/** @type {typeof import('../src/main/show-where/show-where')} */
const { ShowWhere } = require(srcPaths.file('src/main/show-where/show-where'));
/** @type {typeof import('../src/main/reasoning/plan-work')} */
const { PlanWork } = require(srcPaths.file('src/main/reasoning/plan-work'));
/** @type {typeof import('../src/main/manage/plan-proposals')} */
const { PlanProposals } = require(srcPaths.file('src/main/manage/plan-proposals'));
/** @type {typeof import('../src/main/manage/plan-content')} */
const { planContent } = require(srcPaths.file('src/main/manage/plan-content'));

/** @typedef {import('../src/main/show-where/show-where').ShowWhereDeps} Deps */
/** @typedef {import('../src/main/manage/plan-proposals').PlanView} PlanView */

/** @type {ReturnType<Deps['who']>} */
const LOCAL = { provider: 'local', model: 'qwen', effort: '' };
/** @type {ReturnType<Deps['who']>} */
const CLAUDE = { provider: 'claude', model: '', effort: '' };
/** Firefox is at 100,50 and 800 by 600: a place from 0 to 1000 is this many points of it. */
const FOUND = JSON.stringify({ see: 'A page.', target: 'Save', found: true, x: 500, y: 500 });
/** What the local model is asked next, of that place alone. */
const CHECKED = JSON.stringify({ words: 'Save', is: true });
const WRONG = JSON.stringify({ words: 'Cancel', is: false });
const NOT_THERE = JSON.stringify({ see: 'A page.', target: '', found: false, x: 0, y: 0 });

/** A picture that shows something else than the one before. */
const otherPicture = () => {
  const picture = pictureOf(1600, 1200);
  return pictureWith(picture.size, (...of) => Buffer.concat([picture.encode(...of), Buffer.from('other')]));
};

/**
 * @param {{ steps?: import('./reasoning').Step[]; who?: ReturnType<Deps['who']>; level?: import('../src/common/ipc/confirmations-api').Answers; answers?: string[]; sees?: 'windows' | 'user-picks' | 'nothing' | null }} [options]
 * `sees`: null for an app that has no screen yet.
 */
function guiding({ steps = [step({ text: 'Save the page', apps: ['Firefox'] }), step({ text: 'Read it' })], who = LOCAL, level = 'voice-or-click', answers = [FOUND, CHECKED], sees = 'windows' } = {}) {
  const screen = lookingWorld(sees ? { sees } : {});
  const world = {
    who,
    isOn: true,
    isLetOut: true,
    told: 0,
    keys: /** @type {boolean[]} */ ([]),
    asked: /** @type {(Parameters<Deps['thinker']['ask']>)[]} */ ([]),
    recorded: /** @type {[number, string, string][]} */ ([]),
    errors: /** @type {unknown[][]} */ ([]),
    unlocked: /** @type {Parameters<Deps['allow']>[0][]} */ ([]),
    /** What happens as somebody thinks. */
    onThink: /** @type {() => unknown} */ (() => {}),
    /** What happens each time it waits a moment, and how long it has waited in all. */
    onSleep: /** @type {() => unknown} */ (() => {}),
    slept: 0,
    /** What the user answers where the system asks too. */
    say: /** @type {Deps['allow']} */ (() => Promise.resolve()),
  };
  const plans = new PlanProposals({
    changed: (plan) => {
      work.follow(plan);
      where.follow();
    },
  });
  /** @type {import('../src/main/reasoning/plan-work').PlanWorkDeps['sessions']} */
  const sessions = { startThoseOf: async () => [] };
  const work = new PlanWork({ plans, sessions, live: { waitFor: async () => null }, changed: () => {}, log: { error: () => {} } });
  const where = new ShowWhere({
    guided: () => work.guided(),
    who: () => world.who,
    isOn: () => world.isOn,
    mayGoOut: async () => world.isLetOut,
    allow: (asked, signal) => {
      world.unlocked.push(asked);
      return world.say(asked, signal);
    },
    thinker: {
      ask: async (question, asking) => {
        world.asked.push([question, asking]);
        asking.sent(question.user);
        await world.onThink();
        return answers.shift() ?? NOT_THERE;
      },
    },
    record: ({ place }, { app, outcome }) => {
      world.recorded.push([place, app, outcome]);
    },
    clock: {
      now: () => Date.now() + world.slept,
      sleep: async (ms, signal) => {
        world.slept += ms;
        await world.onSleep();
        signal.throwIfAborted();
      },
    },
    changed: () => {
      world.told += 1;
    },
    log: {
      error: (...args) => {
        world.errors.push(args);
      },
    },
  });
  if (sees)
    where.seeWith({
      sees,
      looks: screen.looks,
      looking: () => {
        world.keys.push(where.isLooking);
      },
    });
  plans.propose(planContent({ goal: 'The page is saved', steps }, resolve), level);
  /** @returns {PlanView} */
  const plan = () => {
    const now = plans.current();
    assert.ok(now);
    return now;
  };
  /** The user's yes, by a click: "Guide me", unless it is said otherwise. */
  const approve = (/** @type {'guide' | 'do-it'} */ mode = 'guide') => {
    plans.inSight(plan(), 1, true);
    assert.equal(plans.approve(plan(), mode), 'approved');
  };
  /** What the board says of the step at this place, from 1. */
  const shown = (place = 1) => where.of(plan().content.steps[place - 1]?.id ?? '');
  /** The click on "Show me where", as the board has it now. */
  const click = (/** @type {Partial<Parameters<typeof where.show>[0]>} */ more = {}) => where.show({ plan: plan(), stepId: 'step-1', app: 'Firefox', goesTo: shown()?.goesTo ?? null, ...more });
  /** The same, until it is over. */
  const look = async (/** @type {Parameters<typeof click>[0]} */ more = {}) => {
    const why = click(more);
    await over();
    return why || shown()?.note;
  };
  const over = async () => {
    for (let turn = 0; turn < 300 && where.isLooking; turn += 1) await settled();
  };
  /** The page shows who gets the picture of the first step, for so long until now. */
  const read = (/** @type {number} */ ms, goesTo = 'Claude Code', page = 1) => {
    const seen = { plan: plan(), stepId: 'step-1', goesTo };
    where.inSight(seen, page, true);
    world.slept += ms;
    where.inSight(seen, page, true);
  };
  const done = () => work.stepDone(plan(), plan().content.steps.find((_, at) => plan().steps[at]?.state !== 'done')?.id ?? '');
  return Object.assign(world, { screen, plans, work, where, plan, approve, shown, click, look, over, read, done });
}

module.exports = { CHECKED, CLAUDE, FOUND, LOCAL, NOT_THERE, WRONG, guiding, otherPicture, windowOf };
