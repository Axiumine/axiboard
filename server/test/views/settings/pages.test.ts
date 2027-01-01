// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The rows of Settings that are no setting of the catalog: While you are away, the Claude accounts, the pages that are
// views of their own and the shortcuts.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ViewTarget } from '../../../src/ui/contract';
import { createPreferences } from '../../../src/ui/preferences';
import { accountRows, readAccounts } from '../../../src/views/settings/accounts';
import { awayRows, readAway } from '../../../src/views/settings/away';
import { shortcutRows, squadRows } from '../../../src/views/settings/links';
import type { PressDeps, SettingRow } from '../../../src/views/settings/rows';
import { createFakeLink, type Answers, type FakeLink } from '../../support/fake-link';
import { answering } from './fixtures';

const night = { reserveDay: 80, reserveNight: 0, nightFrom: '22:00', nightTo: '07:00', unread: 'start', morningAt: '' } as const;

const accounts = [
  { id: 'default', dir: '~/.claude', label: '~/.claude', signedIn: true },
  { id: 'work', dir: '~/.claude-work', label: '~/.claude-work', signedIn: false },
];

/** What a row is pressed with, the dialogs answering `replies`; `opened` and `copied` are what it did. */
function deps(link: FakeLink, ...replies: (string | boolean | null)[]) {
  const answers = answering(...replies);
  const opened: [string, ViewTarget][] = [];
  const copied: string[] = [];
  const pressed: PressDeps = {
    link,
    dialogs: answers.dialogs,
    navigation: {
      open: (id, target) => {
        opened.push([id, target]);
      },
      close: () => undefined,
      follow: () => undefined,
    },
    preferences: createPreferences(null),
    prefixKey: 'ctrl+]',
    copy: (text) => copied.push(text) > 0,
  };
  return { ...answers, pressed, opened, copied };
}

const rowIn = (rows: readonly SettingRow[], id: string): SettingRow => rows.find((row) => row.id === id) ?? assert.fail(id);

async function press(row: SettingRow, pressed: PressDeps) {
  assert.ok(row.press, row.id);
  return row.press(pressed);
}

const awayLink = (answers: Answers = {}): FakeLink => createFakeLink({ 'get-unattended-settings': night, 'save-unattended-settings': night, ...answers });

test('While you are away shows each value, and the queue to look at', async () => {
  assert.deepEqual(await readAway(awayLink()), night);
  assert.equal(await readAway(createFakeLink({}, { missing: ['get-unattended-settings'] })), null);
  assert.deepEqual(awayRows(null), []);
  assert.deepEqual(
    awayRows(night).map(({ value }) => value),
    ['80%', '0% (off)', '22:00', '07:00', 'Start anyway, and tell me', 'Off', ''],
  );
  assert.equal(awayRows({ ...night, unread: 'hold', morningAt: '08:00' })[5]?.value, '08:00');
  assert.equal(rowIn(awayRows(night), 'away:queue').opens, 'away.main');
});

test('a value is saved over what is in force by then', async () => {
  const link = awayLink({ 'get-unattended-settings': { ...night, reserveDay: 50 } });
  const asked = deps(link, '23:30');
  assert.deepEqual(await press(rowIn(awayRows(night), 'away:nightFrom'), asked.pressed), { saved: true });
  assert.deepEqual(link.callsOf('save-unattended-settings'), [[{ ...night, reserveDay: 50, nightFrom: '23:30' }]]);
  assert.equal(asked.shown[0]?.initial, '22:00');
});

test('what unread usage does is picked', async () => {
  const link = awayLink();
  const asked = deps(link, 'hold');
  await press(rowIn(awayRows(night), 'away:unread'), asked.pressed);
  assert.deepEqual(
    asked.shown[0]?.choices?.map(({ id }) => id),
    ['start', 'hold'],
  );
  assert.deepEqual(link.callsOf('save-unattended-settings'), [[{ ...night, unread: 'hold' }]]);
});

test('nothing is saved when the dialog is left, the value is the same or it cannot be one', async () => {
  const link = awayLink();
  const row = rowIn(awayRows(night), 'away:reserveDay');
  assert.equal(await press(row, deps(link, null).pressed), null);
  assert.equal(await press(row, deps(link, '80').pressed), null);
  assert.deepEqual(await press(row, deps(link, '200').pressed), { error: 'A percent is a number from 0 to 100.' });
  assert.deepEqual(link.callsOf('save-unattended-settings'), []);
});

test('a refused save says why', async () => {
  const link = awayLink({ 'save-unattended-settings': { error: 'Not now.' } });
  assert.deepEqual(await press(rowIn(awayRows(night), 'away:reserveDay'), deps(link, '10').pressed), { error: 'Not now.' });
});

const accountLink = (answers: Answers = {}): FakeLink => createFakeLink({ 'get-claude-accounts': { accounts, current: 'default', pending: false }, 'add-claude-folder': { ok: true }, 'forget-claude-folder': { ok: true }, ...answers });

test('the Claude accounts are a row each, and one to add a folder', async () => {
  assert.deepEqual(await readAccounts(accountLink()), accounts);
  assert.equal(await readAccounts(createFakeLink({}, { missing: ['get-claude-accounts'] })), null);
  assert.deepEqual(accountRows(null), []);
  assert.deepEqual(
    accountRows(accounts).map(({ title, value }) => [title, value]),
    [
      ['~/.claude', '~/.claude'],
      ['~/.claude-work', '~/.claude-work · not signed in'],
      ['Add a folder…', ''],
    ],
  );
});

test('the name of a folder is shown as text, in its row and in the question', async () => {
  const odd = { id: 'odd', dir: '~/\u001b[31mred', label: '~/\u001b[31mred', signedIn: true };
  const row = rowIn(accountRows([odd]), 'account:odd');
  assert.deepEqual([row.title, row.value], ['~/red', '~/red']);
  const asked = deps(accountLink(), 'forget', false);
  await press(row, asked.pressed);
  assert.deepEqual(
    asked.shown.map(({ title }) => title),
    ['~/red', 'Forget ~/red?'],
  );
});

test('the default account is copied, and never forgotten', async () => {
  const asked = deps(accountLink(), 'copy');
  await press(rowIn(accountRows(accounts), 'account:default'), asked.pressed);
  assert.deepEqual(
    asked.shown[0]?.choices?.map(({ id }) => id),
    ['copy'],
  );
  assert.deepEqual(asked.copied, ['~/.claude']);
});

test('an added account is signed in from a session of its own, or forgotten after a yes', async () => {
  const link = accountLink();
  const row = rowIn(accountRows(accounts), 'account:work');
  const signing = deps(link, 'sign-in');
  await press(row, signing.pressed);
  assert.deepEqual(signing.opened, [['sessions.new', { focusOn: { runtime: 'claude', account: 'work' } }]]);
  await press(row, deps(link, 'forget', false).pressed);
  await press(row, deps(link, null).pressed);
  assert.deepEqual(link.callsOf('forget-claude-folder'), []);
  await press(row, deps(link, 'forget', true).pressed);
  assert.deepEqual(link.callsOf('forget-claude-folder'), [['work']]);
});

test('a folder is added, and a refusal is said', async () => {
  const link = accountLink();
  const row = rowIn(accountRows(accounts), 'account:add');
  await press(row, deps(link, '~/.claude-new').pressed);
  assert.deepEqual(link.callsOf('add-claude-folder'), [['~/.claude-new', false]]);
  link.answer('add-claude-folder', { error: 'Not a folder.' });
  const refused = deps(link, '~/nowhere');
  assert.equal(await press(row, refused.pressed), null);
  assert.deepEqual(refused.notices, ['Not a folder.']);
});

test('the squads page is three rows into the view of agents, and the shortcuts are asked in a dialog', async () => {
  assert.deepEqual(
    squadRows().map(({ opens, focus }) => [opens, focus?.['tab']]),
    [
      ['agents.settings', 'squads'],
      ['agents.settings', 'agents'],
      ['agents.settings', 'files'],
    ],
  );
  const asked = deps(createFakeLink(), null);
  assert.equal(await press(rowIn(shortcutRows(), 'shortcuts'), asked.pressed), null);
  assert.equal(asked.shown[0]?.title, 'Keys and shortcuts');
});
