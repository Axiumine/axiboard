// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// New session with an agent: who it is, what the form shows, what stands in the way and what launch-session is told.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fieldsOf } from '../../../../src/common/unknown-values';
import { VIEWS } from '../../../src/views/sessions/index';
import { agentOptions, givenWith, mayStart, unusableAgent } from '../../../src/views/sessions/new-agent';
import { createFakeLink } from '../../support/fake-link';
import { answer, notice, titleOfDialog } from '../screen';
import { at, viewIn, wait } from '../support/pick';
import { renderView } from '../support/screens';
import { fakeDialogs } from '../support/fakes';
import { project, row, store, type Computer } from './fixtures';

const agents = [row({ permissions: { permissionMode: 'plan' }, model: 'opus' }), row({ id: 'a2', name: 'Coder', cli: 'codex', role: '' }), row({ id: 'a3', name: 'Waiting', approved: false }), row({ id: 'a4', name: 'Old', status: 'archived' })];
const ok = { ok: true, cli: 'claude', account: 'Work', billing: 'subscription', problems: [], notes: ['Its memory is included.'] };
const tracked = project({ tracks: [{ id: 't1', name: 'API', status: 'active', cwd: '/work/fernwood/api', cli: null, sessions: [] }] });

function engine(computer: Computer = {}, answers: Record<string, unknown> = {}) {
  return createFakeLink(
    {
      ...store([tracked]),
      'get-harnesses': [
        { id: 'claude', label: 'Claude', enabled: true },
        { id: 'codex', label: 'Codex', enabled: true },
      ],
      'get-claude-accounts': { accounts: [] },
      'get-effective-settings': { permissionMode: 'bypassPermissions', model: 'sonnet' },
      'launch-session': { sessionId: 'n1' },
      ...answers,
    },
    { computer: { 'get-agent-profiles': agents, 'get-agent-defaults': { project: 'a1', tracks: { t1: 'a2' } }, 'check-agent-start': ok, ...computer } },
  );
}

async function form(focusOn: Record<string, string>, link = engine()) {
  const screen = await renderView(viewIn(VIEWS, 'sessions.new'), { projectId: 'p1', focusOn }, link, { width: 120, height: 80 });
  await screen.run(() => wait(20));
  return { screen, link };
}

const launched = (link: ReturnType<typeof engine>) => fieldsOf(at(link.callsOf('launch-session'), 0)[0]);

test('the agent the view is opened for is sent alone: its own choices are not sent back as the user’s', async () => {
  const { screen, link } = await form({ agent: 'a1' });
  const frame = await screen.frame();
  assert.match(frame, /Reads the changes/);
  assert.match(frame, /Claude Code · Work · uses your subscription/);
  assert.match(frame, /Its memory is included\./);
  assert.ok(!frame.includes('Terminal'));
  await screen.press('ctrl+s');
  const spec = launched(link);
  assert.equal(spec['runtime'], 'claude');
  assert.deepEqual(spec['options'], { agentProfileId: 'a1' });
});

test('only what the user changed goes over the agent’s choices', async () => {
  const { screen, link } = await form({ agent: 'a1' });
  for (let step = 0; step < 12 && !(await screen.frame()).includes('› Model'); step += 1) await screen.press('tab');
  await screen.type('x');
  await screen.press('ctrl+s');
  const options = fieldsOf(launched(link)['options']);
  assert.equal(options['model'], 'opusx');
  assert.deepEqual(options['agentOverrides'], { model: 'opusx' });
  assert.ok(!('permissionMode' in options));
});

test('an agent of another CLI starts on it, and keeps it until the user picks another', async () => {
  const { screen, link } = await form({ agent: 'a2' }, engine({ 'check-agent-start': { ...ok, cli: 'codex', account: '', billing: 'unknown', notes: [] } }));
  await screen.press('ctrl+s');
  assert.equal(launched(link)['runtime'], 'codex');
});

test('a line of the plan takes the default agent of the place, a new session does not', async () => {
  const planned = await form({ planFile: 'plan', planText: 'Item' });
  assert.match(await planned.screen.frame(), /Reviewer \(default agent\)/);
  await planned.screen.press('ctrl+s');
  assert.equal(fieldsOf(launched(planned.link)['options'])['agentProfileId'], 'a1');
  const plain = await form({});
  assert.match(await plain.screen.frame(), /‹ No agent ›/);
  await plain.screen.press('ctrl+s');
  assert.ok(!('agentProfileId' in fieldsOf(launched(plain.link)['options'])));
  assert.equal(plain.link.callsOf('check-agent-start').length, 0);
});

test('the default of the track goes over the default of the project', async () => {
  const link = engine();
  const screen = await renderView(viewIn(VIEWS, 'sessions.new'), { projectId: 'p1', focusOn: { planFile: 'todos' } }, link, { width: 120, height: 80 });
  await screen.run(() => wait(20));
  for (let step = 0; step < 4 && !(await screen.frame()).includes('Coder (default agent)'); step += 1) {
    await screen.press('right');
    await screen.run(() => wait(10));
  }
  assert.match(await screen.frame(), /Coder \(default agent\)/);
});

test('the user can start without the agent offered', async () => {
  const { screen, link } = await form({ planFile: 'plan' });
  await screen.press('tab', 'right', 'right', 'right');
  for (let step = 0; step < 4 && !(await screen.frame()).includes('‹ No agent ›'); step += 1) await screen.press('right');
  await screen.press('ctrl+s');
  assert.ok(!('agentProfileId' in fieldsOf(launched(link)['options'])));
});

for (const [id, why] of [
  ['a3', /waits for your approval/],
  ['a4', /is archived/],
  ['zz', /was deleted/],
] as const) {
  test(`a session asked for with agent ${id} does not start without it`, async () => {
    const { screen, link } = await form({ agent: id });
    assert.match(await screen.frame(), why);
    await screen.press('ctrl+s');
    assert.match(notice(screen) ?? '', why);
    assert.equal(link.callsOf('launch-session').length, 0);
  });
}

test('with no agent that can start, no field offers one, and a problem is still said', async () => {
  const { screen, link } = await form({ agent: 'a3' }, engine({ 'get-agent-profiles': [row({ id: 'a3', name: 'Waiting', approved: false })] }));
  const frame = await screen.frame();
  assert.ok(!frame.includes('‹ No agent ›'));
  assert.match(frame, /waits for your approval/);
  await screen.press('ctrl+s');
  assert.equal(link.callsOf('launch-session').length, 0);
});

test('what stops the agent is shown before and said at the start', async () => {
  const stop = { ...ok, ok: false, billing: 'usage', problems: [{ level: 'stop', code: 'x', text: 'Not signed in.' }], notes: [] };
  const { screen, link } = await form({ agent: 'a1' }, engine({ 'check-agent-start': stop }));
  assert.match(await screen.frame(), /Cannot start: Not signed in\./);
  assert.match(await screen.frame(), /billed by use/);
  await screen.press('ctrl+s');
  assert.equal(notice(screen), 'Not signed in.');
  assert.equal(link.callsOf('launch-session').length, 0);
});

test('a warning is a note on the form, and asked about at the start', async () => {
  const warn = { ...ok, problems: [{ level: 'warn', code: 'x', text: 'Near the limit.' }] };
  const { screen, link } = await form({ agent: 'a1' }, engine({ 'check-agent-start': warn }));
  assert.match(await screen.frame(), /Note: Near the limit\./);
  await screen.press('ctrl+s');
  assert.equal(titleOfDialog(screen), 'Start anyway?');
  await answer(screen, false);
  assert.equal(link.callsOf('launch-session').length, 0);
  await screen.press('ctrl+s');
  await answer(screen, true);
  assert.equal(link.callsOf('launch-session').length, 1);
});

test('a check that cannot be made is said, and the session does not start', async () => {
  const { screen, link } = await form({ agent: 'a1' }, engine({ 'check-agent-start': { error: 'No quota read' } }));
  assert.match(await screen.frame(), /No quota read/);
  await screen.press('ctrl+s');
  assert.equal(notice(screen), 'No quota read');
  assert.equal(link.callsOf('launch-session').length, 0);
});

test('the check is asked of the folder, the CLI and the account that will be used', async () => {
  const asked: unknown[] = [];
  const link = createFakeLink(
    {},
    {
      computer: {
        'check-agent-start': (request: unknown) => {
          asked.push(request);
          return { ...ok, ok: false, problems: [] };
        },
      },
    },
  );
  const dialogs = fakeDialogs();
  const place = { key: 'f', label: '', hint: '', projectPath: '/w' };
  assert.equal(await mayStart({ link, dialogs }, { agent: at(agents, 0), place, runtime: 'terminal', account: 'acc', readOnly: true }), false);
  assert.deepEqual(asked, [{ profileId: 'a1', projectId: null, projectPath: '/w', cli: 'claude', claudeConfigDir: 'acc', readOnly: true }]);
  assert.deepEqual(dialogs.notices, ['This agent cannot start here']);
  const thrown = createFakeLink({}, { computer: { 'check-agent-start': () => Promise.reject(new Error('lost')) } });
  assert.equal(await mayStart({ link: thrown, dialogs }, { agent: at(agents, 0), place, runtime: 'claude' }), false);
  assert.equal(dialogs.notices.at(-1), 'lost');
});

test('the form shows the agent’s choices over the folder’s, and a terminal none of them', () => {
  const given = { model: 'sonnet', permissionMode: 'auto' };
  const reviewer = at(agents, 0);
  assert.deepEqual(givenWith(given, reviewer, 'claude'), { model: 'opus', permissionMode: 'plan' });
  assert.equal(givenWith(given, reviewer, 'terminal'), given);
  assert.equal(givenWith(given, undefined, 'claude'), given);
  assert.equal(givenWith(given, reviewer, 'codex')['model'], 'sonnet');
  assert.deepEqual(agentOptions('a1', given, {}), { agentProfileId: 'a1' });
  assert.equal(unusableAgent(agents, ''), '');
  assert.equal(unusableAgent(agents, 'a1'), '');
});

test('the field for an engine without agents is not there, and nothing of them is asked', async () => {
  const link = createFakeLink({ ...store([tracked]), 'get-harnesses': [{ id: 'claude', label: 'Claude', enabled: true }], 'get-claude-accounts': { accounts: [] }, 'get-effective-settings': {}, 'launch-session': { sessionId: 'n' } }, { missing: ['get-agents'] });
  const { screen } = await form({ planFile: 'plan' }, link);
  assert.ok(!(await screen.frame()).includes('Agent'));
  await screen.press('ctrl+s');
  assert.equal(link.callsOf('get-agent-defaults').length, 0);
  assert.equal(link.callsOf('get-agent-profiles').length, 0);
});

test('a project with no default agent offers none', async () => {
  const { screen } = await form({ planFile: 'plan' }, engine({ 'get-agent-defaults': { project: null, tracks: {} } }));
  assert.match(await screen.frame(), /‹ No agent ›/);
});
