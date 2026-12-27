// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The board: a task thought through, who thought and what left the computer for
// it, and the plan that is changed, explained and thought of again. What comes
// too late, or was cancelled, changes nothing.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');
const { planSaid, resolve, settled, step, takeOut } = require('../testing/reasoning');

const { Board } = require(srcPaths.file('src/main/reasoning/board'));
const { ReasoningProblem } = require(srcPaths.file('src/main/reasoning/problem'));
const { PlanProposals } = require(srcPaths.file('src/main/manage/plan-proposals'));
const { planContent } = require(srcPaths.file('src/main/manage/plan-content'));

const LOCAL = { provider: 'local', model: '', effort: '' };
const CODEX = { provider: 'codex', model: 'm', effort: 'high' };
const contentOf = (more = {}) => planContent(planSaid(more), resolve);
const TWO = [step({ text: 'Scrivi le prove', sessions: [{ project: 'p1', prompt: 'Scrivi' }] }), step({ text: 'Leggi il risultato' })];

/** A board whose thinker answers when the test says so: `thinks[n].give(answer)`, or `.fail(err)`. */
function boardWith({ chosen = LOCAL, enabled = ['claude', 'codex'], mayGoOut = async () => true } = {}) {
  const world = { thinks: [], shown: [], asked: [], errors: [], chosen, isLetOut: false, answers: 'voice-or-click', by: 'hand', carried: [], mayCarryOut: () => false };
  const thinking = (question, { who, signal, sent }) =>
    new Promise((give, fail) => {
      sent('what it was told');
      world.thinks.push({ question, who, signal, give, fail });
    });
  const plans = new PlanProposals({ changed: (plan) => board.planChanged(plan) });
  const board = new Board({
    thinker: { plan: thinking, ask: thinking },
    plans,
    chosen: () => world.chosen,
    localModel: () => 'small',
    isCliEnabled: (cli) => enabled.includes(cli),
    steps: { isYours: () => false, noteOf: () => '', whyNoScreen: () => 'It is turned off.', startedFor: () => [], stateOf: () => 'working' },
    answers: () => world.answers,
    heardBy: () => world.by,
    mayCarryOut: (content, heard) => {
      world.carried.push(heard);
      return world.mayCarryOut(content, heard);
    },
    mayGoOut: async (by, signal) => {
      world.asked.push([by.label, signal.aborted]);
      return mayGoOut(signal);
    },
    isLetOut: () => world.isLetOut,
    projects: () => [{ ref: 'p1', name: 'Sito', id: 'site' }],
    projectInFront: async () => 'site',
    changed: (view) => world.shown.push(view),
    now: () => 7,
    log: { error: (...args) => world.errors.push(args) },
  });
  const answer = async (value) => {
    world.thinks.at(-1)[value instanceof Error ? 'fail' : 'give'](value);
    await settled();
  };
  const planned = async (more) => {
    assert.equal(board.think('Aiutami con i test'), 'thinking');
    await settled();
    await answer({ content: contentOf(more), isInOtherLanguage: false });
  };
  const approve = () => {
    const now = plans.current();
    plans.inSight(now, 1, true);
    assert.equal(plans.approve(now, 'do-it'), 'approved');
  };
  return Object.assign(world, { board, plans, answer, planned, approve });
}

test('a task: who thinks of it, and then the plan, with who else could', async () => {
  const world = boardWith();
  assert.equal(world.board.view(), null);
  assert.equal(world.board.think('Aiutami con i test'), 'thinking');
  const by = { provider: 'local', label: 'Local model', model: '', effort: '' };
  assert.deepEqual(world.shown.at(-1), {
    request: 'Aiutami con i test',
    thinking: { by, at: 'plan', since: 7, asks: false },
    by: null,
    sent: [],
    problem: null,
    isInOtherLanguage: false,
    explanation: null,
    plan: null,
    others: [
      { provider: 'claude', label: 'Claude Code' },
      { provider: 'codex', label: 'Codex' },
    ],
  });
  await settled();
  assert.deepEqual(world.thinks[0].question, { task: 'Aiutami con i test', change: null, projects: [{ ref: 'p1', name: 'Sito', id: 'site' }], inFront: 'p1' });
  await world.answer({ content: contentOf(), isInOtherLanguage: true });
  const { thinking, by: wrote, sent, isInOtherLanguage, plan } = world.board.view();
  assert.deepEqual([thinking, wrote, sent, isInOtherLanguage, plan.state, plan.steps.length, world.asked], [null, by, [], true, 'proposed', 1, []]);
});

test('a plan is approved as the conversation says, as it was asked for and as it comes: a text of others makes it a click', async () => {
  const how = ({ plans }) => plans.current().answers;
  const world = boardWith();
  await world.planned();
  assert.equal(how(world), 'voice-or-click');
  // It came in while somebody thought.
  world.board.think('Aiutami ancora');
  await settled();
  world.answers = 'click';
  await world.answer({ content: contentOf(), isInOtherLanguage: false });
  assert.equal(how(world), 'click');
  // It was there as the task was given, and that conversation ended before the plan came.
  world.board.think('Aiutami di nuovo');
  await settled();
  world.answers = 'voice-or-click';
  await world.answer({ content: contentOf(), isInOtherLanguage: false });
  assert.equal(how(world), 'click');
  // Another thinker has the same task.
  world.board.thinkWith('codex');
  await settled();
  await world.answer({ content: contentOf(), isInOtherLanguage: false });
  assert.equal(how(world), 'click');
  // A task of its own starts again, and a change that comes from such a conversation raises it.
  await world.planned();
  assert.equal(how(world), 'voice-or-click');
  world.answers = 'click';
  world.board.change('Togli la pagina');
  await settled();
  world.answers = 'voice-or-click';
  await world.answer({ content: contentOf({ goal: 'Altro' }), isInOtherLanguage: false });
  assert.equal(how(world), 'click');
});

test('a plan the user lets begin does so as it comes, also after a change; one they do by themselves stays theirs', async () => {
  const world = boardWith();
  world.mayCarryOut = ({ goal }) => goal !== 'Altro';
  const now = () => {
    const { state, mode } = world.plans.current();
    return [state, mode];
  };
  const changed = async (more) => {
    world.board.change('Cambia');
    await settled();
    await world.answer({ content: contentOf(more), isInOtherLanguage: false });
  };
  await world.planned();
  assert.deepEqual([now(), world.carried], [['approved', 'do-it'], [{ by: 'hand', hasOthersText: false }]]);
  await changed({ steps: TWO });
  assert.deepEqual(now(), ['approved', 'do-it']);
  await changed({ goal: 'Altro' });
  assert.deepEqual(now(), ['proposed', null], 'this one is not allowed');
  world.plans.inSight(world.plans.current(), 1, true);
  world.plans.approve(world.plans.current(), 'guide');
  await changed({ steps: TWO });
  assert.deepEqual(now(), ['proposed', null]);
});

test('whether a plan begins by itself is asked with how its task was heard, and with the texts of others that came since', async () => {
  const world = boardWith();
  world.by = 'name';
  await world.planned();
  assert.deepEqual(world.carried, [{ by: 'name', hasOthersText: false }]);
  world.by = 'hand';
  world.plans.clickOnly();
  world.board.change('Cambia');
  await settled();
  await world.answer({ content: contentOf({ goal: 'Altro' }), isInOtherLanguage: false });
  assert.deepEqual(world.carried.at(-1), { by: 'name', hasOthersText: true });
});

test('a CLI: the user is asked first, and what went out is there to read, to the letter', async () => {
  const world = boardWith({ chosen: CODEX });
  await world.planned();
  const { by, sent, others } = world.board.view();
  assert.deepEqual([by, sent, others.map(({ provider }) => provider), world.asked], [{ ...CODEX, label: 'Codex' }, ['what it was told'], ['claude'], [['Codex', false]]]);
  assert.deepEqual(world.shown.map((view) => view.thinking?.asks).slice(0, 2), [true, false], 'it says so while it waits for the yes');
  world.isLetOut = true;
  world.shown.length = 0;
  world.board.thinkWith('codex');
  assert.equal(world.shown[0].thinking.asks, false);
  const refused = boardWith({ chosen: CODEX, mayGoOut: async () => false });
  refused.board.think('x');
  await settled();
  assert.deepEqual([refused.thinks, refused.board.view().sent, refused.board.view().problem], [[], [], 'Nothing was sent, so there is no answer.']);
});

test('cancelled while the user is asked, or while it thinks, nothing goes out and nothing comes of it', async () => {
  let say;
  const world = boardWith({
    chosen: CODEX,
    mayGoOut: () =>
      new Promise((resolveYes) => {
        say = resolveYes;
      }),
  });
  world.board.think('x');
  await settled();
  assert.deepEqual([world.board.cancel(), world.board.view(), world.board.cancel()], [true, null, false]);
  say(true);
  await settled();
  assert.deepEqual([world.thinks, world.board.view()], [[], null]);
  const late = boardWith();
  late.board.think('x');
  await settled();
  late.board.cancel();
  assert.equal(late.thinks[0].signal.aborted, true);
  await late.answer({ content: contentOf(), isInOtherLanguage: false });
  assert.deepEqual([late.plans.current(), late.board.view()], [null, null]);
});

test('another task takes the place of the one that was thought of, and takes away the plan that waited', async () => {
  const world = boardWith();
  await world.planned();
  world.board.think('Un altro compito');
  assert.deepEqual([world.plans.current().state, world.board.view().plan, world.board.view().request], ['withdrawn', null, 'Un altro compito']);
  await settled();
  world.board.think('Un terzo');
  await settled();
  world.thinks[1].give({ content: contentOf({ goal: 'Del secondo' }) });
  await world.answer({ content: contentOf({ goal: 'Del terzo' }) });
  assert.equal(world.board.view().plan.goal, 'Del terzo');
});

test('what goes wrong is on the board in words; what nobody foresaw goes to the log, without the task', async () => {
  const world = boardWith();
  world.board.think('Il mio segreto');
  await settled();
  await world.answer(new ReasoningProblem('Ollama does not answer.'));
  assert.equal(world.board.view().problem, 'Ollama does not answer.');
  assert.equal(world.board.again(), 'thinking');
  assert.deepEqual([world.board.view().problem, world.board.view().thinking.at], [null, 'plan']);
  await settled();
  await world.answer(new TypeError('a bug'));
  assert.equal(world.board.view().problem, 'Something went wrong, and there is no answer.');
  assert.equal(world.errors.length, 1);
  assert.equal(boardWith().board.again(), 'no-plan');
  assert.doesNotMatch(world.errors.flat().map(String).join(' '), /segreto/);
});

test('thought of again by another one: with no model of the first, only if it is on, and the plan there is stays meanwhile', async () => {
  const world = boardWith();
  assert.equal(world.board.thinkWith('claude'), 'no-plan');
  await world.planned();
  assert.deepEqual([world.board.thinkWith('opencode'), world.board.thinkWith('nobody'), world.board.isRewriting()], ['no-plan', 'no-plan', false]);
  assert.equal(world.board.thinkWith('claude'), 'thinking');
  assert.deepEqual([world.board.view().plan.state, world.board.isRewriting()], ['proposed', true]);
  await settled();
  assert.deepEqual(world.thinks[1].who, { provider: 'claude', model: '', effort: '' });
  await world.answer({ content: contentOf({ goal: 'Meglio' }), isInOtherLanguage: false });
  const { plan, by, others } = world.board.view();
  assert.deepEqual([plan.goal, plan.revision, by.provider, others.map(({ provider }) => provider)], ['Meglio', 1, 'claude', ['codex']]);
  world.chosen = CODEX;
  world.board.thinkWith('codex');
  await settled();
  assert.deepEqual(world.thinks[2].who, CODEX, 'the one of Settings, as it is there');
  world.board.thinkWith('local');
  await settled();
  assert.deepEqual(world.thinks[3].who, { provider: 'local', model: 'small', effort: '' });
});

test('a change is a new text to approve, by whoever wrote the first, with what is new in it', async () => {
  const world = boardWith();
  assert.equal(world.board.change('usa Codex'), 'no-plan');
  await world.planned({ steps: TWO, risks: ['Uno'] });
  world.chosen = CODEX;
  assert.equal(world.board.change('aggiungi un passo'), 'thinking');
  await settled();
  const { question, who } = world.thinks[1];
  assert.deepEqual([question.task, question.change.wanted, question.change.plan.steps.length, who.provider], ['Aiutami con i test', 'aggiungi un passo', 2, 'local']);
  await world.answer({ content: contentOf({ steps: [TWO[0], step({ text: 'Pubblica il sito', does: ['publishes'] })], risks: ['Uno', 'Due'] }), isInOtherLanguage: false });
  const { plan } = world.board.view();
  assert.deepEqual([plan.revision, plan.state, plan.answers, plan.steps.map(({ isNew }) => isNew), plan.gone, plan.added], [2, 'proposed', 'click', [false, true], ['Leggi il risultato'], ['Due']]);
});

test('what was thought of a text that changed meanwhile is not used, nor a plan while another is carried out', async () => {
  const world = boardWith();
  await world.planned({ steps: TWO });
  world.board.change('altro');
  await settled();
  assert.equal(takeOut(world.plans, 2), 'removed');
  await world.answer({ content: contentOf(), isInOtherLanguage: false });
  assert.match(world.board.view().problem, /^The plan changed while this was being thought through/);
  assert.equal(world.board.view().plan.revision, 2);
  world.board.again();
  assert.equal(world.board.view().thinking.at, 'change');
  world.board.cancel();
  world.board.thinkWith('claude');
  await settled();
  world.approve();
  await world.answer({ content: contentOf(), isInOtherLanguage: false });
  assert.match(world.board.view().problem, /^A plan is being carried out/);
  assert.deepEqual([world.board.think('x'), world.board.thinkWith('claude')], ['at-work', 'at-work']);
  world.plans.begin(world.plans.current(), 'step-1');
  assert.equal(world.board.change('altro'), 'at-work');
  world.plans.pause();
  assert.equal(world.board.think('x'), 'at-work');
});

test('more words, on the plan or on a step, are of that text alone', async () => {
  const world = boardWith();
  assert.equal(world.board.explain(null), 'no-plan');
  await world.planned({ steps: TWO });
  assert.equal(world.board.explain(3), 'no-plan');
  world.board.explain(2);
  assert.equal(world.board.isRewriting(), false);
  await settled();
  await world.answer(new ReasoningProblem('No.'));
  world.board.again();
  await settled();
  const { question } = world.thinks[2];
  assert.match(question.user, /Explain step 2 better: "Leggi il risultato"\n\nWrite in Italian\.$/);
  assert.match(question.system, /plain words/);
  await world.answer('Perché serve.');
  assert.deepEqual(world.board.view().explanation, { step: 2, source: 'Perché serve.', isUi: false });
  takeOut(world.plans, 1);
  assert.equal(world.board.view().explanation, null);
});

test('a plan made while talking has no task, and nobody else to think of it; it can be changed all the same', async () => {
  const world = boardWith();
  await world.planned();
  world.plans.propose(contentOf({ goal: 'Parlando' }), 'voice-or-click');
  const { request, by, others, plan } = world.board.view();
  assert.deepEqual([request, by, others, plan.goal, plan.steps[0].isNew], ['', null, [], 'Parlando', false]);
  world.board.change('usa Codex');
  await settled();
  assert.equal(world.thinks[1].question.task, 'Parlando');
});

test('what is over goes with the window; what is not over stays', async () => {
  const world = boardWith();
  await world.planned();
  world.board.windowClosed();
  assert.equal(world.board.view().plan.state, 'proposed');
  world.approve();
  world.plans.finish(world.plans.begin(world.plans.current(), 'step-1'), 'done');
  assert.equal(world.board.view().plan.state, 'done');
  world.board.windowClosed();
  assert.equal(world.board.view(), null);
  world.board.think('x');
  world.board.windowClosed();
  assert.equal(world.board.view().request, 'x');
  await settled();
  await world.answer(new ReasoningProblem('No.'));
  world.board.windowClosed();
  assert.equal(world.board.view(), null);
});

test('closed with nothing on it, or with what is over, it is cleared; what goes on stays', async () => {
  const world = boardWith();
  world.board.windowClosed();
  assert.equal(world.board.view(), null);
  await world.planned();
  world.board.windowClosed();
  assert.equal(world.board.view().plan.state, 'proposed');
  world.plans.stop();
  world.board.windowClosed();
  assert.equal(world.board.view(), null);
});

test('a plan that is over is explained by nobody, and what is thought of meanwhile goes on', async () => {
  const world = boardWith({ chosen: { provider: 'claude', model: '', effort: '' } });
  await world.planned();
  world.plans.stop();
  assert.equal(world.board.think('Un altro compito'), 'thinking');
  await settled();
  const { signal } = world.thinks.at(-1);
  assert.deepEqual([world.plans.current().state, world.board.explain(null), world.board.explain(1)], ['withdrawn', 'no-plan', 'no-plan']);
  await settled();
  assert.deepEqual([world.thinks.length, signal.aborted, world.board.view().thinking.at], [2, false, 'plan']);
});
