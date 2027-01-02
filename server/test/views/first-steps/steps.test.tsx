// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Set up Axiboard": each step, what it says in their list, and what its keys do.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { createElement } from 'react';
import type { Alert } from '../../../src/link/link';
import { HostContext } from '../../../src/ui/host';
import { fitStatus } from '../../../src/ui/key-store';
import { VIEWS } from '../../../src/views/first-steps/index';
import { createFakeLink, type Answers, type FakeLink } from '../../support/fake-link';
import { createHosts, renderInShell, type Rendered } from '../../support/render-view';
import { infoWith } from '../settings/fixtures';

const PARTS = [
  { id: 'claude', label: 'Claude Code' },
  { id: 'codex', label: 'Codex' },
  { id: 'opencode', label: 'OpenCode' },
  { id: 'git', label: 'Git' },
];

const ROWS: Record<string, unknown> = {
  claude: { id: 'claude', label: 'Claude Code', state: 'ok', version: '2.0.0', text: 'Sessions can start with it.' },
  codex: { id: 'codex', label: 'Codex', state: 'fix', text: 'Not found. Install it.', command: 'npm i -g codex' },
  opencode: { id: 'opencode', label: 'OpenCode', state: 'unknown', text: 'Cannot be told.' },
};

const OFF = { enabled: false, running: false, port: 47210, clients: [], paired: 0 };
const PAIRING = { link: 'axiboard://pair?code=made-up', expiresAt: Date.now() + 600_000, addresses: ['192.0.2.1'], port: 47210 };

const COPIED = /Sent to the clipboard|cannot copy/;

/** A computer with its phone access, which the switch turns. */
function engine(answers: Answers = {}, { devices = [] as unknown[], clients = [] as unknown[], comesUp = true, computer = {} } = {}): FakeLink {
  let status: unknown = OFF;
  const link = createFakeLink(
    {
      'get-installation-parts': PARTS,
      'check-installation-part': (id: string) => ROWS[id],
      'get-global-settings': infoWith(),
      'get-codex-models': [],
      'set-global-settings': { ok: true, settings: {} },
      ...answers,
    },
    {
      computer: {
        'end-first-steps': null,
        'get-setting': null,
        'remote-access-status': () => status,
        'remote-access-list-devices': devices,
        'remote-access-set-enabled': (on: boolean) => {
          status = on ? { ...OFF, enabled: true, running: comesUp, clients } : OFF;
          return status;
        },
        'remote-access-start-pairing': PAIRING,
        'remote-access-cancel-pairing': true,
        ...computer,
      },
    },
  );
  return link;
}

async function open(t: TestContext, link: FakeLink, size = { width: 100, height: 40 }): Promise<Rendered & { readonly rang: Alert[] }> {
  const definition = VIEWS[0];
  assert.ok(definition);
  const View = definition.component;
  const rang: Alert[] = [];
  const hosts = createHosts(link, 'sessions.start', {});
  hosts.navigation.navigation.open(definition.id, {});
  const node = <HostContext.Provider value={{ dataDir: '', ring: (alert) => rang.push(alert) }}>{createElement(View, { target: {}, focused: true })}</HostContext.Provider>;
  const screen = await renderInShell(node, hosts, size);
  t.after(screen.destroy);
  return { ...screen, rang };
}

const shows = async (screen: Rendered, ...texts: string[]): Promise<void> => {
  const frame = await screen.frame();
  for (const text of texts) assert.ok(frame.includes(text), `${text}\n${frame}`);
};

const labels = (screen: Rendered): (string | undefined)[] => screen.hints().map(({ label }) => label);

test('the agents: which are there, and the command that gets one', async (t) => {
  const link = engine();
  const screen = await open(t, link);
  await shows(screen, 'Set up Axiboard', '1 Agents', 'Claude Code', '3 of 3 on', 'Off', 'Optional', 'Agents on this computer', 'Sessions can start with it.', 'Copy a command with c', 'You find these steps again in Settings › Application.');
  assert.ok(!labels(screen).includes('copy command'));
  await screen.press('down');
  await shows(screen, 'npm i -g codex');
  await screen.press('c');
  assert.match(await screen.frame(), COPIED);
  await screen.press('r');
  assert.equal(link.callsOf('check-installation-part').length, 6);
  assert.ok(labels(screen).includes('continue'));
});

test('a short window lists the step shown alone, and leaves out what does not fit instead of drawing it over', async (t) => {
  const screen = await open(t, engine(), { width: 60, height: 12 });
  const frame = await screen.frame();
  assert.match(frame, /1 Agents[^\n]*\n Agents on this computer[^\n]*\n Axiboard runs the coding agents installed here\. One is/);
  assert.doesNotMatch(frame, /2 Notifications|You find these steps/);
  await screen.press('tab');
  assert.match(await screen.frame(), /2 Permissions/);
  assert.doesNotMatch(await screen.frame(), /1 Agents/);
});

test('with no agent that works each one needs attention', async (t) => {
  const screen = await open(t, engine({ 'check-installation-part': (id: string) => ({ id, label: id, state: 'fix', text: 'Not found.' }) }));
  await shows(screen, 'None found', 'Needs attention', 'Installed another one? Check again with r.');
  assert.ok(labels(screen).includes('skip'));
});

test('parts that cannot be read are said', async (t) => {
  const screen = await open(t, engine({ 'get-installation-parts': { error: 'Not here.' } }));
  await shows(screen, 'Not everything could be checked. Not here.', 'Not checked', 'No agent was checked.');
});

test('the notifications are set, refused ones said, and one is tried', async (t) => {
  const link = engine();
  const screen = await open(t, link);
  await screen.press('3');
  await shows(screen, 'When Axiboard calls you', 'When a Session Needs You', 'Try it');
  await screen.press('return');
  assert.deepEqual(link.callsOf('set-global-settings'), [[{ notifyAttention: false }]]);
  link.answer('set-global-settings', { ok: false, error: 'Refused here.' });
  await screen.press('return');
  await shows(screen, 'Refused here.');
  // A number asked and left: nothing is sent.
  await screen.press('down', 'down', 'return', 'escape');
  assert.equal(link.callsOf('set-global-settings').length, 2);
  await screen.press('end');
  await shows(screen, 'A bell, and a notification');
  await screen.press('return');
  assert.deepEqual(screen.rang, [{ title: 'Axiboard Server', body: 'This is how a session calls you.' }]);
  await shows(screen, 'Sent to your terminal');
});

test('the phone: turned on with no device it shows a code at once, which escape cancels', async (t) => {
  const link = engine();
  const screen = await open(t, link);
  await screen.press('4');
  await shows(screen, 'Axiboard on your phone', 'Mobile app access: Off');
  // On a narrow screen the line has room for these alone, before the way out.
  const kept = fitStatus(screen.hints(), 26).map(({ label }) => label);
  assert.deepEqual(
    kept.filter(Boolean).sort((a, b) => a.localeCompare(b)),
    ['skip', 'turn on'],
  );
  await screen.press('t');
  await shows(screen, 'Scan it with the Axiboard app');
  assert.ok(!(await screen.frame()).includes('First project'));
  assert.ok(!labels(screen).includes('close setup'));
  await screen.press('c');
  assert.match(await screen.frame(), COPIED);
  await screen.press('escape');
  await shows(screen, 'On, port 47210', 'On, with no phone');
  assert.ok(labels(screen).includes('show a code'));
  assert.equal(screen.place().viewId, 'first-steps.steps');
  await screen.press('t');
  await shows(screen, 'Mobile app access: Off');
});

test('the phone with a device: it is named, and another is added on demand', async (t) => {
  const devices = [
    { id: 'd', name: 'Pixel', pairedAt: 0 },
    { id: 'e', name: 'Tablet', pairedAt: 0 },
  ];
  const link = engine({}, { devices, clients: [{ id: 'd' }] });
  const screen = await open(t, link);
  await screen.press('4');
  await screen.press('t');
  await shows(screen, '✓ Pixel · connected', '✓ Tablet');
  assert.ok(labels(screen).includes('add a device'));
  assert.deepEqual(link.callsOf('remote-access-start-pairing'), []);
  await screen.press('a');
  await shows(screen, 'Scan it with the Axiboard app');
});

test('a code that has run out is said and taken off the screen', async (t) => {
  const link = engine({}, { computer: { 'remote-access-start-pairing': { ...PAIRING, expiresAt: Date.now() - 1 } } });
  const screen = await open(t, link);
  await screen.press('4');
  await screen.press('t');
  while (!(await screen.frame()).includes('The pairing code expired.')) await new Promise((resolve) => setTimeout(resolve, 5));
  await shows(screen, 'Mobile app access: On, port 47210');
  assert.equal(link.callsOf('remote-access-cancel-pairing').length, 1);
});

test('what a phone calls itself is drawn as text', async (t) => {
  const screen = await open(t, engine({}, { devices: [{ id: 'd', name: '\u001b[31mRed\u0007', pairedAt: 0 }] }));
  await screen.press('4');
  await screen.press('t');
  await shows(screen, '✓ Red');
});

test('an access that does not come up shows no code, and devices that cannot be read none', async (t) => {
  const broken = (): never => {
    throw new Error('no list');
  };
  const link = engine({}, { comesUp: false, computer: { 'remote-access-list-devices': broken } });
  const screen = await open(t, link);
  await screen.press('4');
  await screen.press('t');
  assert.deepEqual(link.callsOf('remote-access-start-pairing'), []);
});

test('a phone step not yet read takes no key of its own', async (t) => {
  const screen = await open(t, engine({}, { computer: { 'remote-access-status': () => new Promise(() => undefined) } }));
  await screen.press('4');
  assert.ok(!labels(screen).includes('turn on'));
});

test('the steps are gone through by tab, their digits and a click', async (t) => {
  const screen = await open(t, engine());
  await screen.press('tab', 'tab', 'tab', 'tab');
  await shows(screen, 'Your first project', 'Finish without a project');
  assert.ok(!labels(screen).includes('skip'));
  await screen.press('shift+tab');
  await shows(screen, 'Axiboard on your phone');
  await screen.press('1');
  await shows(screen, 'Agents on this computer');
  assert.ok(!labels(screen).includes('back'));
  await screen.click('First project');
  await shows(screen, 'Your first project');
});

test('escape closes the setup and goes back, also when the end cannot be noted', async (t) => {
  const link = engine({}, { computer: { 'end-first-steps': () => Promise.reject(new Error('read-only')) } });
  const screen = await open(t, link);
  await screen.press('escape');
  assert.equal(link.callsOf('end-first-steps').length, 1);
  assert.equal(screen.place().viewId, 'sessions.start');
});

test('the last step ends them with or without a project', async (t) => {
  const link = engine();
  const screen = await open(t, link);
  await screen.press('5', 'return');
  // New project's form takes the place of the steps, which are closed and gone from the way back.
  assert.equal(screen.place().viewId, 'projects.new');
  assert.equal(link.callsOf('end-first-steps').length, 1);
  assert.deepEqual(
    screen.hosts.navigation.places.get().under.map(({ viewId }) => viewId),
    ['sessions.start'],
  );
  await screen.press('down', 'return');
  assert.equal(link.callsOf('end-first-steps').length, 2);
});
