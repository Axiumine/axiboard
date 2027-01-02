// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The step of the permissions: which mode is selected, for whom, and that nothing but Continue saves one.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { createElement } from 'react';
import { VIEWS } from '../../../src/views/first-steps/index';
import { AT_START } from '../../../src/views/first-steps/model';
import { createFakeLink, type FakeLink } from '../../support/fake-link';
import { assertInOrder } from '../../support/in-order';
import { createHosts, renderInShell, type Rendered } from '../../support/render-view';
import { infoWith } from '../settings/fixtures';

const OWN = "Claude Code's own setting";

interface Computer {
  /** The global settings as they are saved. */
  readonly saved?: Record<string, unknown>;
  /** What the check says of Claude Code; none while it is still asked. */
  readonly claude?: Record<string, unknown>;
  readonly read?: () => unknown;
  readonly refused?: string;
}

const CLAUDE = { id: 'claude', label: 'Claude Code', state: 'ok', version: '2.1.345', text: 'Sessions can start with it.' };

function engine({ saved = {}, claude = CLAUDE, read, refused }: Computer = {}): FakeLink {
  let settings = saved;
  return createFakeLink(
    {
      'get-installation-parts': [{ id: 'claude', label: 'Claude Code' }],
      'check-installation-part': claude,
      'get-global-settings': infoWith(),
      'get-codex-models': [],
      'set-global-settings': (patch: Record<string, unknown>) => {
        if (refused !== undefined) return { ok: false, error: refused };
        settings = { ...settings, ...patch };
        return { ok: true, settings };
      },
    },
    {
      computer: {
        'get-setting': read ?? (() => settings),
        'end-first-steps': null,
        'remote-access-status': { enabled: false, running: false, port: 47210, clients: [], paired: 0 },
        'remote-access-list-devices': [],
      },
    },
  );
}

async function open(t: TestContext, link: FakeLink, { isFirstTime = true, width = 100, height = 40 } = {}): Promise<Rendered> {
  const definition = VIEWS[0];
  assert.ok(definition);
  const target = isFirstTime ? { focusOn: AT_START } : {};
  const hosts = createHosts(link, 'sessions.start', {});
  hosts.navigation.navigation.open(definition.id, target);
  const screen = await renderInShell(createElement(definition.component, { target, focused: true }), hosts, { width, height });
  t.after(screen.destroy);
  await screen.press('2');
  return screen;
}

const shows = async (screen: Rendered, ...texts: string[]): Promise<void> => {
  const frame = await screen.frame();
  for (const text of texts) assert.ok(frame.includes(text), `${text}\n${frame}`);
};

const saves = (link: FakeLink) => link.callsOf('set-global-settings');
const onward = (screen: Rendered): string | undefined => screen.hints().find(({ label }) => label === 'continue' || label === 'skip')?.label;

test('at the first start Auto is selected, and Continue saves it, once', async (t) => {
  const link = engine();
  const screen = await open(t, link);
  await shows(screen, 'How Claude Code asks', 'Choose what Claude may do', '(•) Auto', 'suggested', '( ) Manual', '( ) Accept edits', '( ) Bypass', 'blocks what looks risky', 'The software factory and installs');
  assert.deepEqual(saves(link), []);
  await screen.press('tab');
  assert.deepEqual(saves(link), [[{ permissionMode: 'auto' }]]);
  await shows(screen, 'When Axiboard calls you', '✓ 2 Permissions');
  await screen.press('shift+tab', 'tab');
  assert.equal(saves(link).length, 1);
});

test('another mode is picked with Enter or space, and Manual is the one Claude Code calls default', async (t) => {
  const link = engine();
  const screen = await open(t, link);
  await screen.press('down');
  // Only moved to: Auto is still the one picked.
  await shows(screen, '(•) Auto', 'Claude asks before most edits');
  await screen.press('return');
  await shows(screen, '(•) Manual');
  await screen.press('down', 'space', 'tab');
  assert.deepEqual(saves(link), [[{ permissionMode: 'acceptEdits' }]]);
  await screen.press('2', 'up', 'space', 'tab');
  assert.deepEqual(saves(link).at(-1), [{ permissionMode: 'default' }]);
  await shows(screen, 'Manual');
});

test('Bypass says what it means once picked, on 80 columns by 24 rows too, and leaving another way saves nothing', async (t) => {
  const link = engine();
  const screen = await open(t, link, { width: 80, height: 24 });
  assert.doesNotMatch(await screen.frame(), /Nothing checks what Claude does|1 Agents/);
  await screen.click('( ) Bypass');
  await shows(screen, '(•) Bypass', 'The software factory');
  assertInOrder(await screen.frame(), 'Nothing checks what Claude does.', 'virtual', 'machine.');
  await screen.press('shift+tab');
  await screen.press('2');
  await screen.press('4');
  assert.deepEqual(saves(link), []);
});

for (const [name, saved, isFirstTime] of [
  ['none was ever saved', {}, false],
  ['none is what the user chose', { permissionMode: null }, true],
] as const) {
  test(`with no mode Claude Code's own setting is selected, never Auto, and Continue writes nothing: ${name}`, async (t) => {
    const link = engine({ saved });
    const screen = await open(t, link, { isFirstTime });
    await shows(screen, `(•) ${OWN}`, '( ) Auto', `✓`);
    assert.equal(onward(screen), 'continue');
    await screen.press('tab');
    assert.deepEqual(saves(link), []);
  });
}

test('without Claude Code nothing is selected, and the step can be skipped or a mode chosen for when it is there', async (t) => {
  const link = engine({ claude: { id: 'claude', label: 'Claude Code', state: 'fix', text: 'Not found.' } });
  const screen = await open(t, link);
  await shows(screen, 'Claude Code was not found on this computer', '( ) Auto');
  assert.doesNotMatch(await screen.frame(), /\(•\)/);
  assert.equal(onward(screen), 'skip');
  await screen.press('tab');
  assert.deepEqual(saves(link), []);
});

test('with a Claude Code too old for Auto it is not selected, and the step says to update first', async (t) => {
  const screen = await open(t, engine({ claude: { ...CLAUDE, version: '2.1.344' } }));
  await shows(screen, 'Auto needs Claude Code 2.1.345 or newer');
  assert.equal(onward(screen), 'skip');
});

test('a mode that could not be saved is told, and is not taken for saved', async (t) => {
  const link = engine({ refused: 'The disk is full' });
  const screen = await open(t, link);
  await screen.press('tab');
  await shows(screen, 'Not saved: The disk is full', '2 Permissions', 'Not saved');
  await screen.press('2');
  await shows(screen, 'The disk is full', '(•) Auto');
  await screen.press('tab');
  assert.equal(saves(link).length, 2);
});

test('while the settings are read nothing can be picked, and what cannot be read is said', async (t) => {
  const waiting = await open(t, engine({ read: () => new Promise(() => undefined) }));
  await shows(waiting, 'Loading…');
  assert.equal(onward(waiting), 'skip');
  assert.ok(!waiting.hints().some(({ label }) => label === 'choose'));
  const failed = await open(t, engine({ read: () => Promise.reject(new Error('The database is closed')) }));
  await shows(failed, 'The database is closed', 'The settings cannot be read.');
});
