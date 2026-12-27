// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A task thought through: what is asked, of whom, what is taken for a plan, the
// one time it is asked again, and the language it has to be in.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');
const { planSaid, resolve, session, step } = require('../testing/reasoning');

const { Thinker } = require(srcPaths.file('src/main/reasoning/thinker'));
const { languageOf } = require(srcPaths.file('src/main/reasoning/language'));
const { ReasoningProblem } = require(srcPaths.file('src/main/reasoning/problem'));
const { ModelProblem } = require(srcPaths.file('src/main/local-model/problem'));

const LOCAL = { provider: 'local', model: '', effort: '' };
const TASK = 'Aiutami con i test della pagina che ho fatto';
const PROJECTS = [
  { ref: 'p1', name: 'Sito', id: 'id-of-site' },
  { ref: 'p2', name: 'App', id: 'id-of-app' },
];
const ENGLISH = planSaid({ goal: 'The page has the tests it needs', steps: [step({ text: 'Write the tests of the page and run all of them' })] });

/** Whoever thinks gives these answers, one after the other; one that is an error is thrown. */
function thinkerWith(...answers) {
  const world = { asked: [], sent: [], signal: new AbortController().signal };
  const next = (how) => async (question, signal) => {
    world.asked.push({ how, signal, ...question });
    const answer = answers.shift();
    if (answer instanceof Error) throw answer;
    return typeof answer === 'string' ? answer : JSON.stringify(answer);
  };
  const thinker = new Thinker({ local: { answer: next('local') }, cli: { ask: next('cli') }, resolve });
  const plan = (more = {}, who = LOCAL) => thinker.plan({ task: TASK, projects: PROJECTS, inFront: 'p1', change: null, ...more }, { who, signal: world.signal, sent: (message) => world.sent.push(message) });
  return Object.assign(world, { plan });
}

test('a plan of the local model: what it is told, and a session in the project it named by its short name', async () => {
  const world = thinkerWith(planSaid({ steps: [step({ sessions: [session('p2', 'Scrivi i test')] })] }));
  const { content, isInOtherLanguage } = await world.plan();
  const [{ how, system, user, format, maxTokens, signal }] = world.asked;
  assert.deepEqual([how, maxTokens, signal === world.signal, isInOtherLanguage], ['local', 3000, true, false]);
  assert.deepEqual(content.steps[0].sessions[0], { project: 'id-of-app', prompt: 'Scrivi i test', details: [{ label: 'Project', value: 'id-of-app' }], seal: 'seal of id-of-app' });
  assert.deepEqual(format.properties.steps.items.properties.sessions.items.properties.project.enum, ['p1', 'p2']);
  assert.ok(system.includes(JSON.stringify(format)));
  assert.doesNotMatch(system, /Sito|App\b/, 'the names go with what the user said');
  assert.equal(user, `The projects of the user:\n- p1: Sito\n- p2: App\n\nThe project in front of the user: p1\n\nThe task, in the user's words:\n${TASK}\n\nWrite every sentence, the prompts of the sessions too, in Italian.`);
  assert.deepEqual(world.sent, [user]);
});

test('a CLI gets the same with its model and effort; with no project it is told so', async () => {
  const world = thinkerWith(ENGLISH);
  await world.plan({ task: 'zzz', projects: [], inFront: null }, { provider: 'codex', model: 'm', effort: 'high' });
  const [{ how, cli, model, effort, user, schema }] = world.asked;
  assert.deepEqual([how, cli, model, effort], ['cli', 'codex', 'm', 'high']);
  assert.equal(schema.properties.steps.items.properties.sessions.items.properties.project.enum, undefined);
  assert.match(user, /^The user has no project yet\.\n\nThe task, in the user's words:\nzzz\n\nWrite .* in the language of the task\.$/);
});

test('a picture goes to the local model as text, and to a CLI as it is', async () => {
  const thinker = new Thinker({ local: { answer: async (question) => question.images }, cli: { ask: async (question) => question.images }, resolve });
  const images = [Buffer.from('picture')];
  const ask = (provider) => thinker.ask({ system: 's', user: 'u', images }, { who: { ...LOCAL, provider }, signal: new AbortController().signal, sent() {} });
  assert.deepEqual([await ask('local'), await ask('claude')], [['cGljdHVyZQ=='], images]);
});

test('words around the plan do no harm, nor what was left blank', async () => {
  const said = planSaid({ risks: ['', 'Niente'], steps: [step({ sessions: [{ ...session('p1', 'Fai i test'), model: null }] })] });
  const { content } = await thinkerWith(`Ecco il piano:\n\`\`\`json\n${JSON.stringify(said)}\n\`\`\`\nBuon lavoro!`).plan();
  assert.deepEqual([content.risks, Object.keys(content.steps[0].sessions[0])], [['Niente'], ['project', 'prompt', 'details', 'seal']]);
});

test('an answer that is no plan is asked for once more, with what was wrong; then the user is told', async () => {
  const world = thinkerWith('Non lo so', planSaid());
  assert.equal((await world.plan()).content.steps.length, 1);
  assert.match(world.asked[1].user, /You answered:\nNon lo so\n\nThat cannot be used: The answer is not one JSON object\./);
  assert.ok(world.asked[1].user.startsWith(world.asked[0].user));
  assert.equal(world.sent.length, 2);
  const twice = thinkerWith(planSaid({ steps: [] }), planSaid({ goal: '' }));
  await assert.rejects(twice.plan(), (err) => err instanceof ReasoningProblem && /^Local model gave back no plan that can be used, twice\. /.test(err.message));
  assert.equal(twice.asked.length, 2);
});

test('a plan in another language than the task is asked for again, and said to be so when it still is', async () => {
  const world = thinkerWith(ENGLISH, planSaid());
  assert.equal((await world.plan()).isInOtherLanguage, false);
  assert.match(world.asked[1].user, /It has to be written in Italian, all of it\./);
  for (const second of [ENGLISH, 'nothing']) {
    const { content, isInOtherLanguage } = await thinkerWith(ENGLISH, second).plan();
    assert.deepEqual([content.goal, isInOtherLanguage], [ENGLISH.goal, true]);
  }
});

test('a change sends the plan as it was written, and what is wanted', async () => {
  const first = await thinkerWith(planSaid({ steps: [step({ does: ['deletes'], sessions: [{ ...session('p1', 'Fai'), cli: 'codex' }] }), step({ does: [] }), step()] })).plan();
  const world = thinkerWith(planSaid());
  await world.plan({ change: { plan: first.content, wanted: 'usa Codex per tutto' } });
  const [{ user }] = world.asked;
  const plan = JSON.parse(/The plan as it is now:\n(.*)\n/.exec(user)[1]);
  assert.deepEqual(
    plan.steps.map(({ does }) => does),
    [['deletes'], [], ['adds']],
  );
  assert.deepEqual(plan.steps[0].sessions, [{ project: 'p1', cli: 'codex', model: '', effort: '', prompt: 'Fai' }]);
  assert.match(user, /What the user wants changed, in their words:\nusa Codex per tutto\n/);
  const elsewhere = thinkerWith(planSaid());
  await elsewhere.plan({ projects: [], change: { plan: first.content, wanted: 'usa Codex' } });
  assert.match(elsewhere.asked[0].user, /"project":""/, 'a project that is gone has no name');
});

test('what goes wrong is told in words for the user; what nobody foresaw is not hidden', async () => {
  await assert.rejects(thinkerWith(new ModelProblem('offline', 'x')).plan(), (err) => err instanceof ReasoningProblem && err.message === 'Ollama does not answer. Open it, or install it from ollama.com.');
  await assert.rejects(thinkerWith(new TypeError('a bug')).plan(), TypeError);
  const broken = new Thinker({
    local: { answer: async () => JSON.stringify(planSaid({ steps: [step({ sessions: [session('p1', 'x')] })] })) },
    cli: null,
    resolve: () => {
      throw new TypeError('a bug');
    },
  });
  await assert.rejects(broken.plan({ task: TASK, projects: PROJECTS, inFront: null, change: null }, { who: LOCAL, signal: null, sent() {} }), TypeError);
});

test('the language of a text, by its small words', () => {
  assert.deepEqual([TASK, 'Write the tests of the page', 'npm test', 'Usa the file in the src folder con la build', ''].map(languageOf), ['it', 'en', null, null, null]);
});

test('a session in a project that was not listed is asked for as it was named: there is none by that name', async () => {
  const world = thinkerWith(planSaid({ steps: [step({ sessions: [session('p9', 'Scrivi i test')] })] }));
  const { content } = await world.plan();
  assert.equal(content.steps[0].sessions[0].project, 'p9');
});
