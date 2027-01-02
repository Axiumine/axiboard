// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Settings view on the test renderer: its tabs, a change that is saved, the search, Updates and the licences.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { VIEWS } from '../../../src/views/settings/index';
import { createFakeLink, type Answers, type FakeLink, type FakeLinkOptions } from '../../support/fake-link';
import { pressKey } from '../../support/keys';
import { renderView, type Rendered } from '../../support/render-view';
import { infoWith } from './fixtures';

const view = VIEWS.find(({ id }) => id === 'settings.settings') ?? assert.fail('settings.settings');

/** An engine that keeps what is saved. */
function engine(answers: Answers = {}, options: FakeLinkOptions = {}): FakeLink {
  let values: Record<string, unknown> = {};
  return createFakeLink(
    {
      'get-global-settings': () => infoWith(values),
      'set-global-settings': (patch: Record<string, unknown>) => {
        values = { ...values, ...patch };
        return { ok: true, settings: patch };
      },
      'get-codex-models': [],
      'updater-state': { mode: 'auto', phase: 'idle' },
      'updater-check': null,
      'get-app-version': '1.0.0',
      ...answers,
    },
    options,
  );
}

async function open(t: TestContext, link: FakeLink): Promise<Rendered> {
  const screen = await renderView(view, {}, link, { width: 120, height: 45 });
  t.after(screen.destroy);
  return screen;
}

const shows = async (screen: Rendered, ...texts: string[]): Promise<void> => {
  const frame = await screen.frame();
  for (const text of texts) assert.ok(frame.includes(text), `${text}\n${frame}`);
};

test('Application shows its settings and what the desktop has after them, under the tabs', async (t) => {
  const screen = await open(t, engine());
  await shows(screen, 'Application', 'Notifications', 'Editor', 'Shortcuts', 'Claude Code', 'CLIs', 'Theme', 'Accent Color', 'Project Templates', 'Set up Axiboard', 'Phone access', 'Licenses', 'Check for Updates', 'Space on disk');
  assert.ok(screen.hints().some(({ label }) => label === 'search'));
});

test('the arrows change the tab, and go around its ends', async (t) => {
  const screen = await open(t, engine());
  await screen.press('right');
  await shows(screen, 'When a Session Finishes');
  await screen.press('left', 'left');
  await shows(screen, 'Installers', 'the install prompt');
});

test('a switch is saved as it is turned', async (t) => {
  const link = engine();
  const screen = await open(t, link);
  await screen.click('IDE Emulation');
  await screen.press('return');
  assert.deepEqual(link.callsOf('set-global-settings'), [[{ mcpEmulation: true }]]);
  await shows(screen, '✓ Saved', 'Emulate an IDE');
});

test('a refused change says why under the setting', async (t) => {
  const screen = await open(t, engine({ 'set-global-settings': { ok: false, error: 'Refused here.' } }));
  await screen.click('IDE Emulation');
  await screen.press('return');
  await shows(screen, 'Refused here.');
});

test('the search looks through every tab and leads to the setting', async (t) => {
  const link = engine();
  const screen = await open(t, link);
  await screen.press('/');
  await screen.type('when a session finishes');
  await shows(screen, 'Search settings:', '1 setting found', 'Notifications');
  await screen.press('return');
  await shows(screen, 'When a Session Finishes');
  await screen.press('return');
  assert.deepEqual(link.callsOf('set-global-settings'), [[{ notifyFinished: false }]]);
});

test('escape leaves the search', async (t) => {
  const screen = await open(t, engine());
  await screen.press('/');
  await screen.type('zzzz');
  await shows(screen, 'No setting matches');
  await screen.press('escape');
  await shows(screen, 'Theme', 'Notifications');
});

test('the setting under the cursor after the search is left takes Enter at once', async (t) => {
  const screen = await open(t, engine());
  await screen.press('/');
  await screen.type('when a session finishes');
  await screen.press('escape');
  // With no time gone by, as somebody quick presses it.
  await screen.run(() => pressKey(screen.setup.mockInput, 'return'));
  await shows(screen, 'Type to filter');
});

test('Application leads to the licences, and copies what it shows', async (t) => {
  const screen = await open(t, engine());
  await screen.click('Source code');
  await screen.press('return');
  assert.match(await screen.frame(), /Sent to the clipboard|cannot copy/);
  await screen.click('Licenses');
  await screen.press('return');
  assert.equal(screen.place().viewId, 'settings.licences');
});

test('an update is asked for, and only a refusal is noted', async (t) => {
  const link = engine();
  const screen = await open(t, link);
  await screen.click('Check for Updates');
  await screen.press('return');
  assert.equal(link.callsOf('updater-check').length, 1);
  assert.ok(!(await screen.frame()).includes('✓ Saved'));
  link.answer('updater-check', () => Promise.reject(new Error('No feed.')));
  await screen.press('return');
  await shows(screen, 'No feed.');
});

test('settings that cannot be read say why, and what is no setting stays', async (t) => {
  const link = engine({ 'get-global-settings': () => Promise.reject(new Error('No database.')) }, { missing: ['updater-state'] });
  const screen = await open(t, link);
  await shows(screen, 'Error: No database.', 'Check of the installation', 'v1.0.0');
  await screen.press('right');
  await shows(screen, 'Nothing here');
});

test('the cursor starts on the first setting, also when the settings answer late', async (t) => {
  let release = (): void => undefined;
  const late = new Promise<void>((resolve) => {
    release = () => resolve();
  });
  const screen = await open(t, engine({ 'get-global-settings': () => late.then(() => infoWith({})) }));
  await shows(screen, 'Loading…');
  await screen.run(release);
  assert.match(await screen.frame(), /› Theme/);
});

test('the cursor stays on the buttons of the updates as one makes way for the next', async (t) => {
  const link = engine();
  const screen = await open(t, link);
  await screen.click('Check for Updates');
  const heard = async (state: object): Promise<void> => {
    link.answer('updater-state', state);
    await screen.run(() => link.emit('updater-event'));
  };
  await heard({ mode: 'auto', phase: 'checking' });
  assert.doesNotMatch(await screen.frame(), /› Source code/);
  await heard({ mode: 'auto', phase: 'available', version: '2.0.0' });
  assert.match(await screen.frame(), /› Download/);
});

test('a second Enter on Download stops nothing: the cursor does not come to Stop by itself', async (t) => {
  const stops: string[] = [];
  const link = Object.assign(engine({ 'updater-state': { mode: 'auto', phase: 'available', version: '2.0.0' }, 'updater-download': null }), {
    stopUpdate: () => {
      stops.push('stop');
      return Promise.resolve();
    },
  });
  const screen = await open(t, link);
  await screen.click('Download');
  await screen.press('return');
  link.answer('updater-state', { mode: 'auto', phase: 'downloading', version: '2.0.0', percent: 1 });
  await screen.run(() => link.emit('updater-event'));
  assert.match(await screen.frame(), /Stop the download/);
  assert.doesNotMatch(await screen.frame(), /› Stop the download/);
  await screen.press('return');
  assert.deepEqual(stops, []);
  // Whoever goes to it and presses it gives the download up.
  await screen.click('Stop the download');
  await screen.press('return');
  assert.deepEqual(stops, ['stop']);
});
