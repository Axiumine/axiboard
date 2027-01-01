// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "New session", "Resume with options" and "Continue in…" as the desktop's dialogs have them: attached folders, the walk
// to another one, the agent's actions, the checks, and the agent a continued session goes on with.
import type { AgentAction } from '@axiboard/shared/agent-knowledge';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assertInOrder } from '../support/in-order';
import { fieldsOf } from '../../../src/common/unknown-values';
import { VIEWS } from '../../src/views/sessions/index';
import { placesOf } from '../../src/views/sessions/new-model';
import { createFakeLink, type FakeLink } from '../support/fake-link';
import type { Rendered } from '../support/render-view';
import { row } from './agents/fixtures';
import { at, viewIn, wait } from './support/pick';
import { renderView } from './support/screens';

const size = { width: 110, height: 80 };
const ok = { ok: true, cli: 'claude', account: 'Work', billing: 'subscription', problems: [], notes: [] };
const web = {
  id: 'p1',
  name: 'Web',
  root: '/r/web',
  status: 'active' as const,
  snoozedUntil: null,
  defaultCwd: null,
  folders: [
    { path: '/r/web', mode: 'in-place' as const },
    { path: '/r/lib', mode: 'in-place' as const },
  ],
  tracks: [],
  schedules: [],
  sessions: [],
};
const action = (id: string, name: string, prompt: string): AgentAction => ({ id, profileId: 'a1', name, prompt, opens: 'session', shortcut: '', sortOrder: 0 });
const actions = [action('x1', 'Review', 'Review {{branch}} of {{project}}'), action('x2', 'Tidy', 'Tidy it'), action('x3', 'Explain', 'Explain {{selection}}')];
const agents = [row(), row({ id: 'a2', name: 'Coder', cli: 'codex', role: '' }), row({ id: 'a3', name: 'Waiting', approved: false })];

const answers = {
  'get-harnesses': [
    { id: 'claude', label: 'Claude', enabled: true },
    { id: 'codex', label: 'Codex', enabled: true },
  ],
  'get-claude-accounts': { accounts: [] },
  'get-effective-settings': {},
  'get-project-tree': { projects: [web] },
  'get-projects': [],
  'get-session-states': [],
  'get-session-notices': {},
  'get-confirmations': [],
  'launch-session': { sessionId: 'n1' },
  'continue-session': { sessionId: 'n1' },
  'get-folder-git-status': (path: unknown) => (path === '/r/lib' ? { git: true, branch: 'topic' } : { git: false }),
};

const computer = { 'get-agent-profiles': agents, 'get-agent-defaults': { project: null, tracks: {} }, 'get-agent-actions': actions, 'check-agent-start': ok };

const engine = (over: Record<string, unknown> = {}, own: Record<string, unknown> = {}): FakeLink => createFakeLink({ ...answers, ...over }, { computer: { ...computer, ...own } });

const launched = (link: FakeLink, method: 'launch-session' | 'continue-session' = 'launch-session'): Record<string, unknown> => fieldsOf(at(link.callsOf(method), -1)[method === 'launch-session' ? 0 : 1]);

async function goTo(screen: Rendered, label: string): Promise<void> {
  for (let step = 0; step < 40; step += 1) {
    if ((await screen.frame()).includes(`› ${label}`)) return;
    await screen.press('tab');
  }
  assert.fail(`no field ${label}`);
}

async function open(id: string, target: Parameters<typeof renderView>[1], link: FakeLink): Promise<Rendered> {
  const screen = await renderView(viewIn(VIEWS, id), target, link, size);
  await screen.run(() => wait(30));
  return screen;
}

test('the attached folders of a project are places, its own folder once', () => {
  assert.deepEqual(
    placesOf([web], []).map((place) => place.key),
    ['p:p1', 'a:p1:/r/lib'],
  );
});

test('an action of the agent writes the first message, with the project and the branch', async () => {
  const link = engine();
  const screen = await open('sessions.new', { projectId: 'p1', focusOn: { agent: 'a1' } }, link);
  assert.match(await screen.frame(), /New session — r\/web/);
  await goTo(screen, 'Actions');
  assert.doesNotMatch(await screen.frame(), /Explain/);
  await screen.press('right');
  await screen.run(() => wait(30));
  assert.match(await screen.frame(), /Review topic of Web/);
  await screen.press('right');
  assert.match(await screen.frame(), /Tidy it/);
  await screen.press('left');
  await screen.press('ctrl+s');
  await screen.run(() => wait(30));
  assert.equal(launched(link)['initialPrompt'], 'Review topic of Web');
});

test('with no repository and no project, an action says the current branch and the folder', async () => {
  const link = engine({ 'get-project-tree': { projects: [] }, 'get-folder-git-status': { git: false } });
  const screen = await open('sessions.new', { folder: '/elsewhere/tools', focusOn: { agent: 'a1' } }, link);
  await goTo(screen, 'Actions');
  await screen.press('right');
  await screen.run(() => wait(30));
  assert.match(await screen.frame(), /Review the current branch of elsewhere\/tools/);
});

test('another folder is walked to with ctrl+o', async () => {
  const link = engine({ 'get-project-tree': { projects: [] }, 'list-folders': (path: unknown) => ({ path: typeof path === 'string' ? path : '/home/x', parent: null, folders: [] }) });
  const screen = await open('sessions.new', {}, link);
  assert.match(await screen.frame(), /New Claude Session/);
  await screen.press('ctrl+o');
  await screen.press('return');
  assert.match(await screen.frame(), /New Claude Session — home\/x/);
  await screen.press('ctrl+o');
  await screen.press('escape');
  assert.deepEqual(link.callsOf('list-folders'), [[], ['/home/x']]);
  await screen.press('ctrl+s');
  assert.equal(launched(link)['projectPath'], '/home/x');
});

/** A default the form does not show, with one account, and that the desktop's check refuses. */
const UNSAFE = { claudeConfigDir: 'a\u0007' };

test('what the desktop refuses does not start', async () => {
  const link = engine({ 'get-effective-settings': UNSAFE });
  const screen = await open('sessions.new', { projectId: 'p1' }, link);
  await screen.press('ctrl+s');
  assert.match(await screen.frame(), /unsafe characters/);
  assert.equal(link.callsOf('launch-session').length, 0);
});

test('an archived session resumes with options after it left the archive, and "More options" shows the rest', async () => {
  const old = { folder: 'f', projectPath: '/w', sessions: [{ sessionId: 's1', projectPath: '/w', name: 'Old', archived: 1 }] };
  const link = engine({ 'get-projects': (all: unknown) => (all ? [old] : []), 'archive-session': null });
  const screen = await open('sessions.new', { focusOn: { resume: 's1' } }, link);
  assert.match(await screen.frame(), /Unarchive & resume/);
  assert.doesNotMatch(await screen.frame(), /Tools allowed without/);
  await goTo(screen, 'More options');
  await screen.press('space');
  assert.match(await screen.frame(), /Tools allowed without a permission prompt/);
  await screen.press('ctrl+s');
  await screen.run(() => wait(30));
  assert.deepEqual(link.callsOf('archive-session'), [['s1', 0]]);
  assert.equal(launched(link)['mode'], 'resume');
});

const plan = { title: 'Fix', cli: 'claude', projectPath: '/r/web', projectId: 'p1' as string | null, running: false, head: 'h', instructions: 'i', agentProfileId: 'a1' };
const planned = (over: Record<string, unknown> = {}, own: Record<string, unknown> = {}) => engine({ 'plan-continuation': { ...plan, ...over } }, own);

test('a continued session goes on with the agent of the old one, checked before it starts', async () => {
  const link = planned();
  const screen = await open('sessions.handoff', { sessionId: 's1' }, link);
  assert.match(await screen.frame(), /Agent[\s\S]*‹ Reviewer ›[\s\S]*Reads the changes/);
  await screen.press('ctrl+s');
  await screen.run(() => wait(30));
  assert.deepEqual(launched(link, 'continue-session')['options'], { agentProfileId: 'a1' });
  assert.equal(link.callsOf('check-agent-start').length, 1);
});

test('another agent brings its CLI, and "No agent" drops the old one', async () => {
  const link = planned({ projectId: null });
  const screen = await open('sessions.handoff', { sessionId: 's1' }, link);
  await screen.press('right');
  await screen.run(() => wait(30));
  assert.match(await screen.frame(), /‹ Coder ›[\s\S]*‹ Codex ›/);
  await screen.press('ctrl+s');
  await screen.run(() => wait(30));
  assert.equal(launched(link, 'continue-session')['runtime'], 'codex');
  assert.deepEqual(launched(link, 'continue-session')['options'], { agentProfileId: 'a2' });
  await screen.press('right');
  assert.match(await screen.frame(), /‹ No agent ›[\s\S]*‹ Codex ›/);
  await screen.press('ctrl+s');
  await screen.run(() => wait(30));
  assert.equal(launched(link, 'continue-session')['runtime'], 'codex');
  assert.equal(fieldsOf(launched(link, 'continue-session')['options'])['agentProfileId'], '');
});

test('an agent that cannot start, and what the desktop refuses, start nothing; a CLI asked for is picked', async () => {
  const stopped = planned({}, { 'check-agent-start': { ...ok, ok: false, problems: [{ level: 'stop', text: 'Claude is off' }] } });
  const screen = await open('sessions.handoff', { sessionId: 's1' }, stopped);
  await screen.press('ctrl+s');
  await screen.run(() => wait(30));
  assert.match(await screen.frame(), /Claude is off/);
  assert.equal(stopped.callsOf('continue-session').length, 0);
  await screen.destroy();
  const unsafe = engine({ 'plan-continuation': { ...plan, agentProfileId: undefined }, 'get-effective-settings': UNSAFE });
  const refused = await open('sessions.handoff', { sessionId: 's1', focusOn: { runtime: 'codex' } }, unsafe);
  assert.match(await refused.frame(), /‹ Codex ›/);
  await goTo(refused, 'CLI');
  await refused.press('left');
  await refused.press('ctrl+s');
  assert.match(await refused.frame(), /unsafe characters/);
  assert.equal(unsafe.callsOf('continue-session').length, 0);
});

test('with no agents on the engine there is no Agent field, and the instructions written are sent', async () => {
  const link = createFakeLink({ ...answers, 'plan-continuation': { ...plan, agentProfileId: undefined } }, { missing: ['get-agents'] });
  const screen = await open('sessions.handoff', { sessionId: 's1' }, link);
  assert.doesNotMatch(await screen.frame(), /‹ No agent ›/);
  await goTo(screen, 'Instructions');
  await screen.type(' and test');
  await screen.press('ctrl+s');
  await screen.run(() => wait(30));
  assert.equal(launched(link, 'continue-session')['instructions'], 'i and test');
  assert.ok(!('agentProfileId' in fieldsOf(launched(link, 'continue-session')['options'])));
});

test('the form says that the CLI picked cannot start, and how to install it', async () => {
  const rows: Record<string, unknown> = {
    claude: { id: 'claude', label: 'Claude Code', state: 'fix', text: 'Not found. Install it.', command: 'get-claude' },
    codex: { id: 'codex', label: 'Codex', state: 'fix', text: 'It does not start.' },
    opencode: { id: 'opencode', label: 'OpenCode', state: 'ok', text: 'Sessions can start with it.' },
  };
  const link = engine({ 'check-installation-part': (id: string) => rows[id] ?? {} });
  const claude = await open('sessions.new', { focusOn: { runtime: 'claude' } }, link);
  assert.match(await claude.frame(), /Claude Code: Not found\. Install it\./);
  assert.match(await claude.frame(), /To install it: get-claude[\s\S]*See Settings › Application › Installation\./);
  const codex = await open('sessions.new', { focusOn: { runtime: 'codex' } }, link);
  assertInOrder(await codex.frame(), 'Codex: It does not start.', 'See Settings');
  assert.doesNotMatch(await codex.frame(), /To install it/);
  const fine = await open('sessions.new', { focusOn: { runtime: 'opencode' } }, link);
  assert.doesNotMatch(await fine.frame(), /See Settings/);
});

test('with no answer about the CLI, or no check at all, the form says nothing of it', async () => {
  const silent = engine({ 'check-installation-part': {} });
  const first = await open('sessions.new', { focusOn: { runtime: 'claude' } }, silent);
  assert.doesNotMatch(await first.frame(), /See Settings/);
  const shell = await open('sessions.new', { focusOn: { runtime: 'terminal' } }, silent);
  assert.doesNotMatch(await shell.frame(), /See Settings/);
  assert.equal(silent.callsOf('check-installation-part').length, 1);
  const old = createFakeLink(answers, { computer, missing: ['check-installation-part'] });
  const third = await open('sessions.new', { focusOn: { runtime: 'claude' } }, old);
  assert.doesNotMatch(await third.frame(), /See Settings/);
  assert.equal(old.callsOf('check-installation-part').length, 0);
});
