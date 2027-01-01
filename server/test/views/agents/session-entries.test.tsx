// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the agents add to a session: the entries of its menu, its answer back and the request to consult an agent, typed
// and never sent, and the words of the line over it.
import type { Session } from '@axiboard/shared/remote/dto';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import type { RemoteMethod } from '@axiboard/shared/remote/contract';
import type { LiveSessions } from '../../../src/ui/live-sessions';
import { agentItems, agentMarks, learnItems, readAgentFacts, type AgentFacts } from '../../../src/views/agents/session-agent-menu';
import { shortTitle } from '../../../src/views/agents/answer-back';
import { VIEWS as SESSIONS } from '../../../src/views/sessions/index';
import { SessionHeader } from '../../../src/views/sessions/session-header';
import { createFakeLink, type Answers, type FakeLinkOptions } from '../../support/fake-link';
import { createHosts, renderInShell, type Rendered } from '../../support/render-view';
import { fakeDeps, type FakeDeps } from '../support/fakes';
import { answer } from '../screen';
import { choicesOf, listEngine, session as listed } from '../support/lists';
import { closeScreens, engine as overviewEngine, show } from '../support/overview';
import { at, viewIn } from '../support/pick';
import { renderView } from '../support/screens';
import { row } from './fixtures';

afterEach(closeScreens);

const born: Session = { sessionId: 's1', projectPath: '/w', name: 'Answering', agentId: 'a1', agentName: 'Reviewer' };
const origin = { sessionId: 's2', title: 'Fix the login of the shop before the release', canInsert: true };
const facts: AgentFacts = { origin, isTry: true, consultants: true };

const running = { 'get-session-states': [{ sessionId: 's1' }, { sessionId: 's2' }], 'get-confirmations': [] };

const ids = (deps: FakeDeps, session: Session, of?: AgentFacts) => agentItems(deps, session, of).map((item) => item.id);

const run = async (deps: FakeDeps, id: string, of: AgentFacts = facts): Promise<void> => {
  await at(
    agentItems({ ...deps, copy: (text) => deps.dialogs.notice(`copied ${text}`) }, born, of).filter((item) => item.id === id),
    0,
  ).run();
};

test('a session of an agent has its entries, as far as the computer and the session allow them', () => {
  assert.deepEqual(ids(fakeDeps(), born, facts), ['agent-page', 'consult-agent', 'review-work', 'branch-checks', 'compare-tries', 'insert-answer']);
  assert.deepEqual(ids(fakeDeps(), born), ['agent-page', 'review-work', 'branch-checks']);
  assert.deepEqual(ids(fakeDeps(), { ...born, type: 'terminal' }, facts), []);
  const missing: RemoteMethod[] = ['get-agents', 'preview-agent-review', 'get-branch-report'];
  assert.deepEqual(ids(fakeDeps({}, [], { missing }), born), []);
  assert.deepEqual(ids(fakeDeps(), { sessionId: 's1', projectPath: '/w' }), ['review-work', 'branch-checks']);
  assert.equal(agentItems(fakeDeps(), { ...born, agentName: '' }, undefined)[0]?.detail, undefined);
  // Where the answer can only be copied: with a clipboard, and not without one.
  const copyOnly = { ...facts, origin: { ...origin, canInsert: false } };
  assert.ok(agentItems({ ...fakeDeps(), copy: () => true }, born, copyOnly).some((item) => item.id === 'copy-answer'));
  assert.ok(!ids(fakeDeps(), born, copyOnly).some((item) => item.endsWith('-answer')));
  assert.equal(shortTitle('Short'), 'Short');
  assert.equal(shortTitle(origin.title), 'Fix the login of the shop b…');
});

test('a computer that cannot ask a model has nothing to learn from a session', async () => {
  const deps = fakeDeps();
  await at(learnItems(deps, born), 0).run();
  assert.deepEqual(
    deps.navigation.opened.map((one) => one.viewId),
    ['agents.learn'],
  );
  assert.deepEqual(learnItems(fakeDeps({}, [], { missing: ['prepare-agent-learn'] }), born), []);
});

test('the entries open the page of the agent, the review, the branch and the two tries', async () => {
  const deps = fakeDeps();
  for (const id of ['agent-page', 'review-work', 'branch-checks', 'compare-tries']) await run(deps, id);
  assert.deepEqual(
    deps.navigation.opened.map((one) => [one.viewId, one.target.sessionId ?? one.target.focusOn?.['id']]),
    [
      ['agents.page', 'a1'],
      ['agents.review', 's1'],
      ['agents.branch', 's1'],
      ['agents.duel', 's1'],
    ],
  );
});

test('the answer is put in the prompt of the session it was asked from by the computer, and never sent', async () => {
  const deps = fakeDeps({ ...running, 'insert-agent-answer': { ok: true, text: 'Looks fine.' } });
  await run(deps, 'insert-answer');
  assert.deepEqual(deps.link.callsOf('insert-agent-answer'), [['s1', 'type']]);
  assert.equal(deps.link.callsOf('terminal-input').length, 0);
  assert.deepEqual(deps.dialogs.notices, ['Put in the other session, not sent']);
  // Its terminal shows what was put in its prompt, before anything is sent with it.
  assert.deepEqual(deps.navigation.opened, [{ viewId: 'terminal.live', target: { sessionId: 's2' } }]);
  await run(deps, 'copy-answer', { ...facts, origin: { ...origin, canInsert: false } });
  assert.deepEqual(deps.link.callsOf('insert-agent-answer').at(-1), ['s1', 'copy']);
  assert.deepEqual(deps.dialogs.notices.at(-1), 'copied Looks fine.');
});

test('a session that is not running, or that the computer refuses, takes no answer', async () => {
  const gone = fakeDeps({ 'get-session-states': [] });
  await run(gone, 'insert-answer');
  assert.deepEqual(gone.dialogs.notices, ['Not sent: the session is not running.']);
  const refused = fakeDeps({ ...running, 'insert-agent-answer': { error: 'The agent is still answering.' } });
  await run(refused, 'insert-answer');
  assert.deepEqual(refused.dialogs.notices, ['The agent is still answering.']);
  assert.equal(refused.navigation.opened.length, 0);
});

const agents = [row({ role: 'Reads the changes' }), row({ id: 'a2', name: 'Closed', callable: false }), row({ id: 'a3', name: 'Bare', role: '' })];

test('"Let this session ask" puts the request in its prompt and shows its terminal', async () => {
  const deps = fakeDeps({ ...running, 'get-agent-profiles': agents, 'insert-agent-request': { ok: true, text: 'Ask…' } }, ['a1', null]);
  await run(deps, 'consult-agent');
  assert.deepEqual(deps.dialogs.offered(), ['a1', 'a3']);
  assert.deepEqual(deps.link.callsOf('insert-agent-request'), [['s1', 'a1', 'type']]);
  assert.deepEqual(deps.navigation.opened, [{ viewId: 'terminal.live', target: { sessionId: 's1' } }]);
  await run(deps, 'consult-agent');
  assert.equal(deps.link.callsOf('insert-agent-request').length, 1);
  const held = fakeDeps({ 'get-session-states': [], 'get-agent-profiles': agents }, ['a1']);
  await run(held, 'consult-agent');
  assert.equal(held.navigation.opened.length, 0);
});

const view = { id: 'd1', title: 'Add it', kept: null, sides: [] };
const factsOf = (answers: Answers, session: Pick<Session, 'sessionId' | 'agentId' | 'type'> = born, options: FakeLinkOptions = {}) => readAgentFacts(createFakeLink(answers, options), session);

test('what the computer says of a session before its menu; what cannot be read leaves its entry out', async () => {
  assert.deepEqual(await factsOf({ 'get-agent-ask-origin': origin, 'get-agent-duel': view, 'get-agent-profiles': agents }), facts);
  const none = { origin: null, isTry: false, consultants: false };
  assert.deepEqual(await factsOf({}, { ...born, type: 'terminal' }), none);
  assert.deepEqual(await factsOf({ 'get-agent-ask-origin': null, 'get-agent-duel': null }), none);
  assert.deepEqual(await factsOf({ 'get-agent-ask-origin': { error: 'x' }, 'get-agent-duel': { error: 'x' }, 'get-agent-profiles': { error: 'x' } }), none);
  assert.deepEqual(await factsOf({}, born), none);
  assert.deepEqual(await factsOf({}, { sessionId: 's1' }), none);
  assert.deepEqual(await factsOf({}, born, { missing: ['get-agents', 'get-agent-ask-origin', 'get-agent-duel'] }), none);
});

test("the agent's mark of a card opens its page; a card of no agent has none", () => {
  const opened: unknown[] = [];
  const open = (viewId: string, target: unknown) => opened.push([viewId, target]);
  assert.deepEqual(agentMarks({ open }, {}), []);
  at(agentMarks({ open }, born), 0).run();
  assert.deepEqual(opened, [['agents.page', { focusOn: { id: 'a1' } }]]);
});

const data = (session: Partial<Session>): LiveSessions => ({ projects: [], folders: [{ folder: 'f', projectPath: '/w', sessions: [{ ...born, ...session }] }], live: {}, notices: { ready: new Set(), attention: new Set() }, confirmations: [], loading: false, error: null, reload: () => undefined });

const report = (over: Record<string, unknown> = {}) => ({ base: { ref: 'main', commit: 'abc' }, risks: [{ text: 'Changes a workflow', files: ['ci.yml'] }], weakened: [], removedTests: [], testFiles: [], isPartial: false, repository: '/w', repositories: ['/w'], ...over });
const review = { id: 'r1', verdict: 'pass', stale: false };

async function header(answers: Answers, session: Partial<Session> = {}) {
  const link = createFakeLink(answers);
  const hosts = createHosts(link, 'terminal.live', { sessionId: 's1' });
  const screen = await renderInShell(<SessionHeader target={{ sessionId: 's1' }} data={data(session)} />, hosts, { width: 160, height: 5 });
  return { link, screen };
}

const pressed = async (screen: Rendered, text: string): Promise<string> => {
  await screen.click(text);
  return screen.place().viewId;
};

test('the line over a session says what its branch, its review and its try have, and each opens its screen', async () => {
  const { screen } = await header({ 'get-branch-report': report(), 'get-agent-reviews': [review], 'get-agent-duel': view });
  assert.match(await screen.frame(), /◇ Reviewer[\s\S]*! 1 thing to look at[\s\S]*Review: pass[\s\S]*Compare the two tries/);
  assert.equal(await pressed(screen, '! 1 thing to look at'), 'agents.branch');
  assert.equal(await pressed(screen, 'Review: pass'), 'agents.review');
  assert.equal(await pressed(screen, 'Compare the two tries'), 'agents.duel');
  assert.equal(await pressed(screen, '◇ Reviewer'), 'agents.page');
  await screen.destroy();
});

test('tests that changed with nothing to look at are said; a branch with neither has no mark', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const { screen, link } = await header({ 'get-branch-report': report({ risks: [], testFiles: ['a.test.js'] }), 'get-agent-reviews': [{ ...review, verdict: 'issues', stale: true }], 'get-agent-duel': null }, { agentId: '' });
  const frame = await screen.frame();
  assert.match(frame, /Tests changed[\s\S]*Review: issues \(outdated\)/);
  assert.ok(!frame.includes('Compare the two tries'));
  // The name stays where the session has no agent any more to open.
  assert.equal(await pressed(screen, '◇ Reviewer'), 'terminal.live');
  const reads = (): number => link.callsOf('get-agent-reviews').length;
  const before = reads();
  await screen.run(() => t.mock.timers.tick(20_000));
  assert.equal(reads(), before + 1);
  await screen.run(() => link.emit('cli-busy-state', 's1', false));
  assert.equal(reads(), before + 2);
  link.answer('get-branch-report', report({ risks: [] }));
  link.answer('get-agent-reviews', []);
  await screen.run(() => link.emit('cli-busy-state', 's1', false));
  await screen.run(() => link.emit('cli-busy-state', 's2', false));
  await screen.run(() => t.mock.timers.tick(20_000));
  assert.equal(reads(), before + 3);
  assert.ok(!(await screen.frame()).includes('Tests changed'));
  await screen.destroy();
});

test('the line over a session born from Ask puts its answer back in one press', async () => {
  const { screen, link } = await header({ ...running, 'get-agent-ask-origin': origin, 'insert-agent-answer': { ok: true, text: 'Fine.' } });
  assert.match(await screen.frame(), /Insert in “Fix the login of the shop b…”/);
  assert.equal(await pressed(screen, 'Insert in'), 'terminal.live');
  assert.deepEqual(link.callsOf('insert-agent-answer'), [['s1', 'type']]);
  assert.deepEqual(screen.place().target, { sessionId: 's2' });
  await screen.destroy();
});

test('where the answer can only be copied, the line copies it', async () => {
  const { screen, link } = await header({ 'get-agent-ask-origin': { ...origin, canInsert: false }, 'insert-agent-answer': { ok: true, text: 'Fine.' } });
  assert.match(await screen.frame(), /Copy answer/);
  await screen.click('Copy answer');
  assert.deepEqual(link.callsOf('insert-agent-answer'), [['s1', 'copy']]);
  await screen.destroy();
});

test('the menu of a card has what the agents add', async () => {
  const link = overviewEngine();
  link.answer('get-projects', [{ folder: 'h', projectPath: '/work/harbor-app', sessions: [{ ...born, projectId: 'harbor', projectPath: '/work/harbor-app', modified: new Date().toISOString() }] }]);
  link.answer('get-agent-profiles', agents);
  link.answer('get-agent-ask-origin', origin);
  link.answer('get-agent-duel', null);
  const screen = await show({ link });
  await screen.rightClick('Answering');
  const offered = choicesOf(screen);
  for (const id of ['agent-page', 'consult-agent', 'insert-answer']) assert.ok(offered.includes(id), id);
  await answer(screen, null);
});

test('the menu of a row of the list has what the agents add', async () => {
  const link = listEngine([listed('s1', 'Answering', { agentId: 'a1', projectId: 'p1' })], { 'get-agent-profiles': agents, 'get-agent-ask-origin': origin, 'get-agent-duel': null });
  const screen = await renderView(viewIn(SESSIONS, 'sessions.list'), {}, link, { width: 120, height: 30 });
  await screen.press('.');
  const offered = choicesOf(screen);
  for (const id of ['consult-agent', 'insert-answer']) assert.ok(offered.includes(id), id);
  await answer(screen, null);
  await screen.destroy();
});

test('a plain terminal reads nothing of the agents', async () => {
  const { screen, link } = await header({}, { type: 'terminal', agentId: '', agentName: '' });
  await screen.frame();
  assert.deepEqual(
    link.calls.map((call) => call.method).filter((method) => /agent|branch/.test(method)),
    [],
  );
  await screen.destroy();
});
