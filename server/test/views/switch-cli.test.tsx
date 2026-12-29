// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What was turned on for one CLI or folder never starts a session of another: every switch, in both forms.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fieldsOf } from '../../../src/common/unknown-values';
import { VIEWS } from '../../src/views/sessions/index';
import { createFakeLink } from '../support/fake-link';
import type { Rendered } from '../support/render-view';
import { viewIn, wait } from './support/pick';
import { renderView } from './support/screens';

const CLIS = ['claude', 'codex', 'opencode'];
const BYPASS: Readonly<Partial<Record<string, string>>> = { codex: 'Bypass Approvals and Sandbox', opencode: 'Auto-approve Permissions' };
const SIZE = { width: 100, height: 80 };

const answers = {
  'get-harnesses': CLIS.map((id) => ({ id, label: id, enabled: true })),
  'get-claude-accounts': { accounts: [] },
  'get-effective-settings': (path: unknown) => (path === '/r/a' ? { permissionMode: 'bypassPermissions', model: 'of-a' } : { model: 'of-b' }),
  'get-project-tree': { projects: [] },
  'get-projects': ['/r/a', '/r/b'].map((projectPath) => ({ folder: projectPath, projectPath, sessions: [] })),
  'get-session-states': [],
  'get-session-notices': {},
  'get-confirmations': [],
  'launch-session': { sessionId: 'n' },
  'plan-continuation': { title: 'T', cli: 'claude', projectPath: '/r/b', running: false, head: 'h', instructions: 'i' },
  'continue-session': { sessionId: 'n' },
};

/** Tabs until the field with this label has the keyboard. */
async function goTo(screen: Rendered, label: string): Promise<void> {
  for (let step = 0; step < 40; step += 1) {
    if ((await screen.frame()).includes(`› ${label}`)) return;
    await screen.press('tab');
  }
  assert.fail(`no field ${label}`);
}

/** Moves the choice of the CLI from one to another. */
async function choose(screen: Rendered, label: string, steps: number): Promise<void> {
  await goTo(screen, label);
  for (let step = 0; step < steps; step += 1) await screen.press('right');
}

/** Turns the bypass of `from` on, goes to `to`, and returns the options that would start. */
async function switching(viewId: string, from: string, to: string): Promise<Record<string, unknown>> {
  const link = createFakeLink(answers);
  const resumed = viewId === 'sessions.handoff';
  const screen = await renderView(viewIn(VIEWS, viewId), resumed ? { sessionId: 's' } : {}, link, SIZE);
  const label = resumed ? 'Agent' : 'With';
  const count = resumed ? CLIS.length : CLIS.length + 1;
  await choose(screen, label, CLIS.indexOf(from));
  const bypass = BYPASS[from];
  if (bypass) {
    await goTo(screen, bypass);
    await screen.press('space');
    assert.match(await screen.frame(), /\[x\] On/);
  }
  await choose(screen, label, (CLIS.indexOf(to) - CLIS.indexOf(from) + count) % count);
  await screen.press('ctrl+s');
  await screen.run(() => wait(20));
  const call = resumed ? link.callsOf('continue-session')[0]?.[1] : link.callsOf('launch-session')[0]?.[0];
  await screen.destroy();
  return fieldsOf(fieldsOf(call)['options']);
}

for (const viewId of ['sessions.new', 'sessions.handoff']) {
  for (const from of CLIS) {
    for (const to of CLIS.filter((one) => one !== from)) {
      test(`${viewId}: nothing of ${from} starts ${to}`, async () => {
        const options = await switching(viewId, from, to);
        assert.notEqual(options['dangerouslySkipPermissions'], true);
      });
    }
  }
}

test("another folder starts with its own defaults, not the first one's", async () => {
  const link = createFakeLink(answers);
  const screen = await renderView(viewIn(VIEWS, 'sessions.new'), { folder: '/r/a' }, link, SIZE);
  await goTo(screen, 'First message');
  await screen.type('Go');
  await goTo(screen, 'Where');
  await screen.press('right');
  await screen.run(() => wait(20));
  await screen.press('ctrl+s');
  const spec = fieldsOf(link.callsOf('launch-session')[0]?.[0]);
  assert.equal(spec['projectPath'], '/r/b');
  assert.equal(spec['initialPrompt'], 'Go');
  assert.equal(fieldsOf(spec['options'])['model'], 'of-b');
  assert.notEqual(fieldsOf(spec['options'])['permissionMode'], 'bypassPermissions');
  await screen.destroy();
});
