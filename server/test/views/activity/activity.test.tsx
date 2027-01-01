// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Activity view: the overview of a period, the sessions with their timelines, and the search.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { VIEWS } from '../../../src/views/activity/index';
import { detailLines } from '../../../src/views/activity/model';
import { readEditor } from '../../../src/views/schedules/editor-data';
import { action, overview, page, SETTINGS } from '../../support/activity-data';
import { createFakeLink } from '../../support/fake-link';
import { show } from '../../support/work';

const TARGET = { projectId: 'p1' };
const ANSWERS = { 'get-activity': overview(), 'search-activity': page() };

const open = (answers: Parameters<typeof show>[2] = ANSWERS, target: Parameters<typeof show>[1] = TARGET, options: Parameters<typeof show>[3] = { height: 80 }) => show(VIEWS, target, answers, options);

test('the overview says what the agents did, what it cost and what comes back', async () => {
  const view = await open();
  const frame = await view.frame();
  for (const words of [
    'Overview',
    'Period: last 30 days',
    'Sessions: 2 · Actions: 40',
    'Signals',
    'npm test',
    'Reviews of the harness',
    '○ Write a script',
    '✓ Done one',
    'Tokens and cost',
    'claude-x',
    'Week of 30 Nov',
    'Tools used most',
    '3 errors (75%)',
    'Commands that come back',
    '3 times in 2 sessions, 1 failed',
  ]) {
    assert.ok(frame.includes(words), words);
  }
  await view.destroy();
});

test('p goes through the periods and each one is read', async () => {
  const view = await open();
  await view.press('p');
  assert.deepEqual(view.link.callsOf('get-activity').at(-1), ['p1', {}]);
  await view.press('p');
  assert.ok((await view.frame()).includes('Period: last 7 days'));
  await view.destroy();
});

test('what a project turned off is not drawn, and empty parts say so', async () => {
  const off = await open({ 'get-activity': overview({ settings: { ...SETTINGS, index: false } }) });
  assert.ok((await off.frame()).includes('The index of the actions is turned off'));
  await off.destroy();
  const bare = overview({
    settings: { index: true, view: true, cost: false, review: false },
    progress: { done: 1, total: 4 },
    tools: [],
    commands: [],
  });
  const view = await open({ 'get-activity': bare });
  const frame = await view.frame();
  assert.ok(frame.includes('Reading past sessions: 1 of 4 transcripts'));
  assert.ok(frame.includes('No tool was used in this period.'));
  assert.ok(!frame.includes('Signals'));
  await view.destroy();
  const quiet = await open({ 'get-activity': overview({ signals: [], reviews: [], usage: [], weeks: [], tools: Array.from({ length: 15 }, (_, at) => ({ tool: `T${at}`, count: 1, errors: 0 })) }) });
  const second = await quiet.frame();
  for (const words of ['Nothing stands out yet.', 'No tokens were read in this period.', 'and 3 more']) assert.ok(second.includes(words), words);
  await quiet.destroy();
});

test('an answer that refuses is shown', async () => {
  const view = await open({ 'get-activity': { error: 'No such project' } });
  assert.ok((await view.frame()).includes('Error: No such project'));
  await view.destroy();
});

test('s shows the actions of a signal, x every action again', async () => {
  const view = await open();
  await view.press('s');
  await view.answer(null);
  await view.press('s');
  await view.answer('0');
  assert.ok((await view.frame()).includes('signal: npm test'));
  await view.press('x');
  assert.ok(!(await view.frame()).includes('signal: npm test'));
  await view.destroy();
});

test('v reviews the sessions after a yes, o opens a review', async () => {
  const view = await open({ ...ANSWERS, 'review-activity': { sessionId: 's7' } });
  await view.press('v');
  await view.answer(false);
  assert.equal(view.link.callsOf('review-activity').length, 0);
  await view.press('v');
  await view.answer(true);
  assert.deepEqual(view.place(), { viewId: 'sessions.chat', target: { projectId: 'p1', sessionId: 's7' } });
  await view.press('o');
  await view.answer(null);
  await view.press('o');
  await view.answer('s9');
  assert.equal(view.place().target.sessionId, 's9');
  await view.destroy();
});

test('u updates memory.md and m restores it after a yes', async () => {
  const view = await open({
    ...ANSWERS,
    'start-memory-update': { sessionId: 'm1' },
    'get-activity-memory': { lines: 10, hash: 'h', copies: 1, copy: { name: 'memory.1.md', at: '2026-12-01T10:00:00Z', lines: 8 } },
    'restore-memory': { saved: 'memory.2.md' },
  });
  await view.press('u');
  assert.equal(view.place().target.sessionId, 'm1');
  await view.press('m');
  assert.match(view.asked(), /Replace memory\.md \(10 lines\)/);
  await view.answer(false);
  await view.press('m');
  await view.answer(true);
  assert.deepEqual(view.link.callsOf('restore-memory'), [['p1', 'memory.1.md', 'h']]);
  assert.match(view.noticed(), /axiboard-backup\/memory\.2\.md/);
  view.link.answer('restore-memory', { saved: null });
  await view.press('m');
  await view.answer(true);
  assert.equal(view.noticed(), 'memory.md was restored.');
  view.link.answer('get-activity-memory', { lines: 10, hash: 'h', copies: 0, copy: null });
  await view.press('m');
  assert.match(view.noticed(), /the same as its copies/);
  await view.destroy();
});

test('w changes what the project keeps, asking before the index goes', async () => {
  const view = await open({ ...ANSWERS, 'get-activity-settings': { ...SETTINGS, output: false }, 'save-activity-setting': SETTINGS });
  await view.press('w');
  await view.answer(null);
  await view.press('w');
  await view.answer('cost');
  assert.deepEqual(view.link.callsOf('save-activity-setting'), [['p1', 'cost', false]]);
  await view.press('w');
  await view.answer('index');
  assert.match(view.asked(), /Turn off the index\?/);
  await view.answer(false);
  assert.equal(view.link.callsOf('save-activity-setting').length, 1);
  await view.press('w');
  await view.answer('index');
  await view.answer(true);
  assert.deepEqual(view.link.callsOf('save-activity-setting').at(-1), ['p1', 'index', false]);
  await view.destroy();
});

test('the sessions open their timelines, with their filters', async () => {
  const view = await open();
  await view.press('right');
  assert.ok((await view.frame()).includes('Fix the importer'));
  await view.press('return');
  const frame = await view.frame();
  assert.ok(frame.includes('npm test'));
  assert.ok(frame.includes('git diff'));
  await view.press('e');
  assert.deepEqual(view.link.callsOf('search-activity').at(-1), ['p1', { sessionId: 's1', limit: 50, state: 'error' }]);
  await view.press('a');
  await view.answer(null);
  await view.press('a');
  await view.answer('reviewer');
  assert.deepEqual(view.link.callsOf('search-activity').at(-1), ['p1', { sessionId: 's1', limit: 50, state: 'error', agentType: 'reviewer' }]);
  await view.press('c');
  assert.equal(view.place().viewId, 'sessions.chat');
  await view.press('escape');
  assert.ok(!(await view.frame()).includes('git diff'));
  await view.destroy();
});

test('an action opens with all that is kept of it', async () => {
  const view = await open(ANSWERS, { projectId: 'p1', focusOn: { session: 's1' } });
  await view.press('down', 'return');
  const frame = await view.frame();
  for (const words of ['Tool', 'Bash', '✗ failed', 'Took', 'Output', '5 k chars', 'Session', 'Fix the importer', 'Its task', 'Read the diff', 'Its model', 'git diff']) assert.ok(frame.includes(words), words);
  await view.press('escape', 'down', 'return');
  assert.ok((await view.frame()).includes('no result yet'));
  await view.destroy();
});

test('a timeline that is not in the period says so, and an empty one why', async () => {
  const view = await open({ 'get-activity': overview({ sessions: [] }), 'search-activity': page({ actions: [], agents: [] }) }, { projectId: 'p1', focusOn: { session: 'gone' } });
  const frame = await view.frame();
  assert.ok(frame.includes('This session is not in the period.'));
  assert.ok(frame.includes('No action was read for this session.'));
  await view.press('e');
  assert.ok((await view.frame()).includes('No action of this session failed.'));
  await view.press('a', 'escape');
  assert.ok((await view.frame()).includes('No session did anything in this period.'));
  await view.destroy();
});

test('a search takes words and filters, asks for more pages and goes to a timeline', async () => {
  const pages = [page({ more: true }), page({ actions: [], more: false })];
  const view = await open({ 'get-activity': overview(), 'search-activity': (_id: string, search: { after?: number }) => (search.after ? pages[1] : pages[0]) }, { projectId: 'p1', focusOn: { view: 'search', period: 'all' } });
  assert.ok((await view.frame()).includes('There are more: press n.'));
  await view.press('n');
  assert.ok(view.link.callsOf('search-activity').some(([, search]) => JSON.stringify(search).includes('"after":4')));
  await view.press('t');
  await view.answer(null);
  await view.press('t');
  await view.answer('diff');
  assert.ok((await view.frame()).includes('“diff”'));
  await view.press('e');
  assert.ok((await view.frame()).includes('only the errors'));
  await view.press('a');
  await view.answer(':main');
  assert.ok((await view.frame()).includes('agent :main'));
  await view.press('o');
  assert.ok((await view.frame()).includes('Fix the importer'));
  await view.destroy();
});

test('a search with nothing says which nothing, and a refusal stays on screen', async () => {
  const empty = await open({ 'get-activity': overview(), 'search-activity': page({ actions: [], agents: [] }) }, { projectId: 'p1', focusOn: { view: 'search' } });
  assert.ok((await empty.frame()).includes('No action was read in this period.'));
  await empty.press('e');
  assert.ok((await empty.frame()).includes('No action matches.'));
  await empty.destroy();
  const refused = await open({ 'get-activity': overview(), 'search-activity': { error: 'Index is off' } }, { projectId: 'p1', focusOn: { kind: 'retried', subject: 'Bash' } });
  assert.ok((await refused.frame()).includes('Error: Index is off'));
  await refused.destroy();
});

test('a search opens the detail of an action, and the timeline from it', async () => {
  const view = await open({ 'get-activity': overview(), 'search-activity': page({ titles: {} }) }, { projectId: 'p1', focusOn: { view: 'search' } });
  await view.press('return', 'o');
  assert.ok((await view.frame()).includes('Fix the importer'));
  await view.destroy();
});

test('a page with no titles or agents draws', async () => {
  const view = await open({ 'get-activity': overview(), 'search-activity': { actions: [], more: false } }, { projectId: 'p1', focusOn: { view: 'search' } });
  assert.ok((await view.frame()).includes('No action was read in this period.'));
  await view.destroy();
});

test('a timeline of one agent with nothing says so', async () => {
  const view = await open({ 'get-activity': overview(), 'search-activity': page({ actions: [] }) }, { projectId: 'p1', focusOn: { session: 's1' } });
  await view.press('a');
  await view.answer('reviewer');
  assert.ok((await view.frame()).includes('No action matches.'));
  await view.destroy();
});

test('the sessions of a project without costs, and the note of a long list', async () => {
  const [session] = overview().sessions;
  assert.ok(session);
  const many = Array.from({ length: 100 }, (_, at) => ({ ...session, sessionId: `s${at}` }));
  const view = await open({ 'get-activity': overview({ sessions: many, settings: { ...SETTINGS, cost: false } }) }, { projectId: 'p1', focusOn: { view: 'sessions' } });
  const frame = await view.frame();
  assert.ok(frame.includes('The latest hundred sessions of the period.'));
  assert.ok(!frame.includes('$1.50'));
  await view.destroy();
});

test('an action says all of itself, also with a time that is none and nothing aimed at', () => {
  const lines = detailLines(action({ state: 'open', durationMs: null, target: '', at: 'never' }), undefined).map((line) => line.text);
  assert.ok(lines.some((line) => line.startsWith('Ended') && line.includes('no result yet')));
  assert.ok(lines.some((line) => line.includes('never')));
  assert.ok(!lines.includes('Aimed at'));
});

test('an Activity that was turned off is turned on from the same key', async () => {
  const off = { ...SETTINGS, index: false };
  const view = await open({ 'get-activity': overview({ settings: off }), 'get-activity-settings': off, 'save-activity-setting': SETTINGS });
  await view.press('w');
  await view.answer('index');
  assert.deepEqual(view.link.callsOf('save-activity-setting'), [['p1', 'index', true]]);
  await view.destroy();
});

test('escape on an action leaves it, and not the timeline', async () => {
  const view = await open(ANSWERS, { projectId: 'p1', focusOn: { session: 's1' } });
  await view.press('return', 'escape');
  assert.ok((await view.frame()).includes('git diff'));
  await view.press('escape');
  assert.ok(!(await view.frame()).includes('git diff'));
  await view.destroy();
});

const big = { ...action({ outputChars: 5000 }), title: 'Fix the importer' };
const small = { ...action({ id: 9, agent: 'a1', target: '', callId: 'c9' }), title: 'Fix the importer' };

test('l lists the largest outputs, each copied, shown where it happened or opened in its timeline', async () => {
  const view = await open({ ...ANSWERS, 'get-activity': overview({ largest: [big, small] }) });
  assert.match(await view.frame(), /Largest outputs[\s\S]*5 k chars/);
  await view.press('l');
  assert.match(await view.frame(), /Largest outputs/);
  await view.press('y');
  assert.match(view.noticed(), /clipboard|cannot copy/);
  await view.press('return', 'y', 'escape', 'down', 'return', 'escape', 'up', 's');
  assert.deepEqual(view.place(), { viewId: 'sessions.chat', target: { projectId: 'p1', sessionId: 's1', focusOn: { call: 'c1', at: '2026-12-02T14:03:09Z' } } });
  await view.press('escape');
  assert.ok((await view.frame()).includes('Totals'));
  await view.press('l', 'o');
  assert.match(await view.frame(), /Fix the importer/);
  await view.destroy();
});

test('t and c search the actions of a tool or a command, b picks the tool of the search', async () => {
  const view = await open();
  const last = (): unknown => view.link.callsOf('search-activity').at(-1)?.[1];
  await view.press('t');
  await view.answer(null);
  await view.press('c');
  await view.answer(null);
  assert.equal(view.link.callsOf('search-activity').length, 0);
  await view.press('t');
  await view.answer('Bash');
  assert.match(await view.frame(), /tool Bash/);
  assert.match(JSON.stringify(last()), /"tool":"Bash"/);
  await view.press('b');
  await view.answer(null);
  await view.press('b');
  await view.answer('');
  assert.doesNotMatch(JSON.stringify(last()), /"tool"/);
  await view.press('left', 'left', 'c');
  await view.answer('0');
  assert.match(JSON.stringify(last()), /"text":"npm test"/);
  await view.destroy();
});

test('what a session wrote is drawn as text, with no escape of its own', () => {
  const red = '\u001b[31mred\u0007';
  const written = detailLines(action({ agent: 'a1', target: red, subagent: { type: 'x', task: red, model: 'm' } }), red);
  assert.ok(written.some((line) => line.text === 'red'));
  assert.doesNotMatch(written.map((line) => line.text).join(''), /\[31m/);
});

test('a command that is a script of many lines is named on one short line', async () => {
  const script = `printf '\u001b[31mred'\n${'x'.repeat(200)} the-end`;
  const view = await open({ ...ANSWERS, 'get-activity': overview({ commands: [{ target: script, count: 2, errors: 0, sessions: 1 }] }) });
  await view.press('c');
  await view.answer('0');
  const frame = await view.frame();
  assert.match(frame, /“printf 'red'\s+x+/);
  assert.doesNotMatch(frame, /the-end”|\[31m/);
  await view.destroy();
});

test('shift+v schedules the review each week, where tasks can be scheduled', async () => {
  const view = await open();
  await view.press('shift+v');
  assert.deepEqual(view.place(), { viewId: 'schedules.edit-project', target: { projectId: 'p1', focusOn: { review: '1' } } });
  await view.destroy();
  const old = await open(ANSWERS, TARGET, { height: 80, link: { missing: ['list-schedules'] } });
  await old.press('shift+v');
  assert.equal(old.place().viewId, 'activity.main');
  await old.destroy();
});

test('the editor opened from the review starts on a review each week', async () => {
  const link = createFakeLink({ 'list-schedules': [], 'get-project-tree': { projects: [] }, 'get-harnesses': [] }, { missing: ['get-agents', 'get-global-settings'] });
  const editor = await readEditor(link, { projectId: 'p1', focusOn: { review: '1' } });
  assert.deepEqual(editor.first, { name: 'Review of the harness', prompt: '/review-sessions', every: 'week' });
});
