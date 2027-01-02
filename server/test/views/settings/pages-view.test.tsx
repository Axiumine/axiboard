// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Settings on the test renderer: the tab another view asks for, the pages beside the settings, and what follows a change
// made elsewhere.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import type { ViewTarget } from '../../../src/ui/contract';
import { VIEWS as ACCESS } from '../../../src/views/access/index';
import { VIEWS } from '../../../src/views/settings/index';
import { createFakeLink, type Answers, type FakeLink, type FakeLinkOptions } from '../../support/fake-link';
import { renderView, type Rendered } from '../../support/render-view';
import { infoWith } from './fixtures';

const view = VIEWS.find(({ id }) => id === 'settings.settings') ?? assert.fail('settings.settings');
const apps = ACCESS.find(({ id }) => id === 'access.apps') ?? assert.fail('access.apps');

const night = { reserveDay: 80, reserveNight: 0, nightFrom: '22:00', nightTo: '07:00', unread: 'start', morningAt: '' };

/** An engine that keeps the settings, the Editor's preferences one by one as the computer does. */
function engine(answers: Answers = {}, options: FakeLinkOptions = {}): FakeLink {
  let info = infoWith();
  const known: Answers = {
    'get-global-settings': () => info,
    'set-global-settings': (patch: { editorPrefs?: Record<string, boolean> }) => {
      info = infoWith({ ...info.values, ...patch, editorPrefs: { ...info.values.editorPrefs, ...patch.editorPrefs } });
      return { ok: true, settings: info.values };
    },
    'get-codex-models': [],
    'updater-state': { mode: 'off', phase: 'idle' },
    'get-app-version': '1.0.0',
    'get-unattended-settings': night,
    'save-unattended-settings': night,
    'get-claude-accounts': { accounts: [{ id: 'default', dir: '~/.claude', label: '~/.claude', signedIn: true }], current: 'default', pending: false },
    ...answers,
  };
  return createFakeLink(known, options);
}

async function open(t: TestContext, link: FakeLink, target: ViewTarget = {}): Promise<Rendered> {
  const screen = await renderView(view, target, link, { width: 120, height: 45 });
  t.after(screen.destroy);
  return screen;
}

const shows = async (screen: Rendered, ...texts: string[]): Promise<void> => {
  const frame = await screen.frame();
  for (const text of texts) assert.ok(frame.includes(text), `${text}\n${frame}`);
};

test('another view opens a tab, and a row of it', async (t) => {
  const screen = await open(t, engine(), { focusOn: { tab: 'application', row: 'projectsRoot' } });
  await shows(screen, '› Projects Folder');
});

test('an engine that says nothing of updates has the version alone, with nothing to explain', async (t) => {
  const screen = await open(t, engine({}, { missing: ['updater-state'] }), { focusOn: { tab: 'application', row: 'version' } });
  await shows(screen, '› Version', 'v1.0.0');
});

test('a tab that is none leaves Settings on Application', async (t) => {
  const screen = await open(t, engine(), { focusOn: { tab: 'nowhere' } });
  await shows(screen, '› Theme');
});

test('Editor has the preferences the terminal’s editor follows, and the language servers', async (t) => {
  const link = engine();
  const screen = await open(t, link, { focusOn: { tab: 'editor' } });
  await shows(screen, 'Usages', 'Vim Mode', 'Language Servers');
  assert.doesNotMatch(await screen.frame(), /Minimap|Sticky Scroll|Show Whitespace/);
  await screen.press('return');
  await screen.press('down', 'down', 'return');
  assert.deepEqual(link.callsOf('set-global-settings'), [[{ editorPrefs: { usageHints: false } }], [{ languageServers: false }]]);
});

test('Claude Code lists the accounts, and reads them again when one comes or goes', async (t) => {
  const link = engine();
  const screen = await open(t, link, { focusOn: { tab: 'claude' } });
  await shows(screen, 'Claude accounts', '~/.claude', 'Add a folder…');
  const read = link.callsOf('get-claude-accounts').length;
  await screen.run(() => link.emit('claude-accounts-changed', null));
  assert.ok(link.callsOf('get-claude-accounts').length > read);
});

test('a row asked for on a tab that is still read is there when it comes', async (t) => {
  const slow = Promise.withResolvers<unknown>();
  const screen = await open(t, engine({ 'get-unattended-settings': () => slow.promise }), { focusOn: { tab: 'agents', row: 'away:nightFrom' } });
  await shows(screen, 'Loading…');
  await screen.run(() => slow.resolve(night));
  await shows(screen, '› Night begins');
});

test('a tab says why what it shows was not read', async (t) => {
  const failed = (words: string) => () => Promise.reject(new Error(words));
  const link = engine({ 'get-claude-accounts': failed('No accounts.'), 'get-unattended-settings': failed('No night.') });
  const claude = await open(t, link, { focusOn: { tab: 'claude' } });
  await shows(claude, 'Error: No accounts.');
  const clis = await open(t, link, { focusOn: { tab: 'agents' } });
  await shows(clis, 'Error: No night.');
});

test('the search finds a value of While you are away, which is then saved', async (t) => {
  const link = engine();
  const screen = await open(t, link);
  await screen.press('/');
  await screen.type('night begins');
  await screen.press('return');
  await shows(screen, '› Night begins', 'While you are away');
  await screen.press('return');
  await screen.press('backspace', 'backspace', 'backspace', 'backspace', 'backspace');
  await screen.type('23:30');
  await screen.press('return');
  assert.deepEqual(link.callsOf('save-unattended-settings'), [[{ ...night, nightFrom: '23:30' }]]);
  await shows(screen, '✓ Saved');
});

test('a row of a page that is a view of its own opens it on its section', async (t) => {
  const screen = await open(t, engine(), { focusOn: { tab: 'squads' } });
  await shows(screen, 'Squads', 'Files');
  await screen.press('down', 'return');
  assert.deepEqual(screen.place(), { viewId: 'agents.settings', target: { focusOn: { tab: 'agents' } } });
});

test('a CLI that comes or goes is read again', async (t) => {
  const link = engine();
  const screen = await open(t, link);
  await screen.settle();
  const read = link.callsOf('get-global-settings').length;
  await screen.run(() => link.emit('harnesses-changed'));
  assert.ok(link.callsOf('get-global-settings').length > read);
});

test('Apps outside Axiboard follow what changes elsewhere', async (t) => {
  const link = createFakeLink({}, { computer: { 'external-apps-state': { isOn: false, clients: [], addresses: [], projects: [] } } });
  const screen = await renderView(apps, {}, link);
  t.after(screen.destroy);
  await screen.settle();
  const read = link.callsOf('external-apps-state').length;
  await screen.run(() => link.emit('external-apps-changed'));
  assert.ok(link.callsOf('external-apps-state').length > read);
});
