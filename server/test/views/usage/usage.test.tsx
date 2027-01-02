// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Stats view: the limits of each CLI, Claude's activity and the accounts of Claude Code.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { VIEWS } from '../../../src/views/usage/index';
import { show } from '../../support/work';

const ACCOUNTS = {
  accounts: [
    { id: 'default', dir: '/home/x/.claude', label: 'Personal', signedIn: true },
    { id: 'work', dir: '/home/x/.claude-work', label: 'Work', signedIn: false },
  ],
  current: 'default',
  pending: false,
};

const USAGE = {
  limits: [
    { label: 'Current session', percent: 42.9, reset: 'at 18:00' },
    { label: 'Week', percent: 95 },
  ],
  readAt: new Date(2026, 11, 29, 9, 5).getTime(),
};
const CODEX = { _rateLimited: true, retryAfterSeconds: 120 };
const STATS = {
  totalSessions: 3,
  totalMessages: 40,
  firstSessionDate: '2026-12-01T10:00:00Z',
  lastComputedDate: '2026-12-28',
  dailyActivity: [{ date: '2026-12-28', messageCount: 12, sessionCount: 2 }],
};

const ANSWERS = {
  'get-claude-accounts': ACCOUNTS,
  'get-usage': USAGE,
  'get-codex-usage': CODEX,
  'get-stats': STATS,
  'refresh-stats': { stats: STATS },
};

test('it draws the limits of each CLI, the activity and the accounts', async () => {
  const view = await show(VIEWS, {}, ANSWERS, { height: 90 });
  const frame = await view.frame();
  for (const words of ['Claude (Personal)', 'Current session', '42%', 'Resets at 18:00', '95% !', 'Read at 09:05', 'Codex', 'Asked too often; try again in 2 minutes.', 'Total Sessions: 3', 'Total Messages: 40', 'Last 30 days', 'Claude accounts', '● Personal', 'Work (not signed in)']) {
    assert.ok(frame.includes(words), words);
  }
  await view.destroy();
});

test('r works the statistics out again, a goes to the next account', async () => {
  const view = await show(VIEWS, {}, ANSWERS);
  await view.press('r');
  assert.deepEqual(view.link.callsOf('refresh-stats'), [['default']]);
  // Codex is asked to read its usage now, and what it then has is shown.
  assert.ok(view.link.callsOf('get-codex-usage').some(([force]) => force === true));
  view.link.answer('get-codex-usage', (force: unknown) => (force === true ? Promise.reject(new Error('gone')) : CODEX));
  await view.press('a');
  assert.deepEqual(view.link.callsOf('get-usage').at(-1), ['work']);
  view.link.answer('refresh-stats', { statsError: 'claude is not signed in' });
  await view.press('r');
  assert.match(view.noticed(), /Stats refresh failed. claude is not signed in/);
  await view.destroy();
});

test('n adds the folder of an account, asking once more for one with other files', async () => {
  const view = await show(VIEWS, {}, { ...ANSWERS, 'add-claude-folder': (_folder: string, sure: boolean) => (sure ? { ok: true } : { ok: false, confirm: 'It has other files.' }) });
  await view.press('n');
  await view.answer('  ');
  await view.press('n');
  await view.answer(null);
  assert.equal(view.link.callsOf('add-claude-folder').length, 0);
  await view.press('n');
  await view.answer(' ~/.claude-two ');
  assert.match(view.asked(), /It has other files/);
  await view.answer(false);
  assert.deepEqual(view.link.callsOf('add-claude-folder'), [['~/.claude-two', false]]);
  await view.press('n');
  await view.answer('~/.claude-two');
  await view.answer(true);
  assert.deepEqual(view.link.callsOf('add-claude-folder').at(-1), ['~/.claude-two', true]);
  view.link.answer('add-claude-folder', { ok: false });
  await view.press('n');
  await view.answer('/nowhere');
  assert.equal(view.noticed(), 'The folder could not be added.');
  await view.destroy();
});

test('x forgets an account after a yes, never the first one', async () => {
  const view = await show(VIEWS, {}, { ...ANSWERS, 'forget-claude-folder': { ok: true } });
  await view.press('x');
  assert.deepEqual(view.offered(), ['work']);
  await view.answer(null);
  await view.press('x');
  await view.answer('work');
  assert.match(view.asked(), /Forget Work\?/);
  await view.answer(false);
  assert.equal(view.link.callsOf('forget-claude-folder').length, 0);
  await view.press('x');
  await view.answer('work');
  await view.answer(true);
  assert.deepEqual(view.link.callsOf('forget-claude-folder'), [['work']]);
  await view.destroy();
});

test('s signs an account in with a new session, and says when all are signed in', async () => {
  const view = await show(VIEWS, {}, ANSWERS);
  await view.press('s');
  await view.answer(null);
  await view.press('s');
  await view.answer('work');
  assert.deepEqual(view.place(), { viewId: 'sessions.new', target: { focusOn: { runtime: 'claude', account: 'work' } } });
  view.link.answer('get-claude-accounts', { ...ACCOUNTS, accounts: [ACCOUNTS.accounts[0]] });
  await view.press('r');
  await view.press('s');
  assert.equal(view.noticed(), 'Every account is signed in.');
  await view.destroy();
});

test('with one account and nothing read it says so, and an error stays an error', async () => {
  const view = await show(
    VIEWS,
    {},
    {
      'get-claude-accounts': () => Promise.reject(new Error('no accounts')),
      'get-usage': { _error: true },
      'get-codex-usage': () => Promise.reject(new Error('codex is gone')),
      'get-stats': () => Promise.reject(new Error('no stats')),
    },
  );
  const frame = await view.frame();
  for (const words of ['Could not read the usage.', 'codex is gone', 'Claude activity: no stats']) assert.ok(frame.includes(words), words);
  await view.press('a', 's');
  await view.destroy();
});

test('while nothing has answered yet it says it is loading, and statistics without totals draw', async () => {
  let release = (): void => {};
  const held = new Promise((resolve) => {
    release = () => resolve({});
  });
  const view = await show(VIEWS, {}, { 'get-claude-accounts': held.then(() => ({ accounts: [], current: 'default', pending: false })), 'get-usage': () => held, 'get-codex-usage': () => held, 'get-stats': () => held });
  assert.ok((await view.frame()).includes('Loading…'));
  await view.run(release);
  assert.ok((await view.frame()).includes('Not used on this computer.'));
  await view.destroy();
});

test('with no account added there is none to forget, and no statistics is said', async () => {
  const view = await show(VIEWS, {}, { ...ANSWERS, 'get-claude-accounts': { ...ACCOUNTS, accounts: ACCOUNTS.accounts.slice(0, 1) }, 'get-stats': null });
  assert.ok((await view.frame()).includes('No stats data found. Run some sessions first.'));
  await view.press('x');
  assert.equal(view.noticed(), 'There is no added account to forget.');
  assert.deepEqual(view.offered(), []);
  await view.destroy();
});
