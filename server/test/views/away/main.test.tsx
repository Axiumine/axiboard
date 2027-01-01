// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "While you are away": its four sections, what is done to a row, and the mark and the commands it offers from anywhere.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clockOf, nightWindow } from '@axiboard/shared/agents-away-unattended';
import { awayRows, awayText, listRow, sessionOfRow } from '../../../src/views/away/model';
import { AwayFront } from '../../../src/views/away/front';
import { VIEWS } from '../../../src/views/away/index';
import { createHosts, renderInShell } from '../../support/render-view';
import { engine } from '../agents/fixtures';
import { answer, notice, titleOfDialog } from '../screen';
import { viewIn } from '../support/pick';
import { renderView } from '../support/screens';
import { night, wait } from './fixtures';

const queued = night();
const review = night({ id: 'n2', text: 'Add the tax', status: 'review', sessionId: 's1', branch: 'night/tax-abc123' });

const answers = (over: Record<string, unknown> = {}) => ({
  'get-unattended-state': { night: [queued, review, night({ id: 'n3', text: 'Gone one', status: 'cancelled' })], waits: [wait()] },
  'get-morning-summary': [
    { kind: 'done', text: 'Scheduled task ran', sessionId: 's9' },
    { kind: 'stopped', text: 'The night \u001b[31mjob', sessionId: null },
  ],
  'change-night-item': { ok: true },
  'cancel-night-item': { ok: true },
  'cancel-session-wait': { ok: true },
  ...over,
});

async function view(over: Record<string, unknown> = {}) {
  const link = engine({}, answers(over));
  const screen = await renderView(viewIn(VIEWS, 'away.main'), {}, link, { width: 140, height: 40 });
  return { link, screen };
}

test('the four sections show what waits, without the cancelled and with no escape sequence', async () => {
  const { screen } = await view();
  const frame = await screen.frame();
  for (const words of [/Branches to review/, /Add the tax/, /Tonight/, /Fix the cart/, /Sessions that wait/, /Deploy the shop/, /Since the last summary/, /The night job/]) assert.match(frame, words);
  assert.doesNotMatch(frame, /Gone one/);
});

test('enter opens the session of a row: a terminal while it runs, else its messages', async () => {
  const ended = await view();
  await ended.screen.press('return');
  assert.deepEqual(ended.screen.place(), { viewId: 'sessions.chat', target: { sessionId: 's1' } });
  const running = await view({ 'get-session-states': [{ sessionId: 's1', exited: false }] });
  await running.screen.press('return');
  assert.equal(running.screen.place().viewId, 'terminal.live');
});

test('a queued task has a new start time once it reads as one, and is cancelled after a yes', async () => {
  const { screen, link } = await view();
  await screen.press('down');
  // Never the start it has, whatever the time the test runs at.
  const later = clockOf(queued.startAt + 5 * 60 * 1000);
  for (const typed of [null, clockOf(queued.startAt), 'soon']) {
    await screen.press('t');
    await answer(screen, typed);
  }
  assert.equal(notice(screen), 'Write the time as HH:MM.');
  assert.equal(link.callsOf('change-night-item').length, 0);
  await screen.press('t');
  await answer(screen, later);
  assert.deepEqual(link.callsOf('change-night-item'), [['n1', nightWindow(later, clockOf(queued.until), new Date())]]);
  await screen.press('x');
  assert.equal(titleOfDialog(screen), 'Cancel this handed over task?');
  await answer(screen, false);
  await screen.press('x');
  await answer(screen, true);
  assert.deepEqual(link.callsOf('cancel-night-item'), [['n1']]);
  await screen.press('return');
  assert.match(notice(screen) ?? '', /Fix the cart/);
});

test('a wait is stopped after a yes, and what is refused is said', async () => {
  const { screen, link } = await view({ 'cancel-session-wait': { error: 'This wait is over already.' } });
  await screen.press('down', 'down', 'w');
  await answer(screen, false);
  await screen.press('w');
  await answer(screen, true);
  assert.deepEqual(link.callsOf('cancel-session-wait'), [['w1']]);
  assert.equal(notice(screen), 'This wait is over already.');
});

test('the keys lead to hand over and to the settings, and read again', async () => {
  const { screen, link } = await view();
  await screen.press('r');
  assert.equal(link.callsOf('get-morning-summary').length, 2);
  await screen.press('h');
  assert.equal(screen.place().viewId, 'away.hand-over');
  await screen.press('o');
  assert.deepEqual(screen.place(), { viewId: 'settings.settings', target: { focusOn: { tab: 'agents', row: 'away:reserveDay' } } });
});

test('with nothing there each section says so, and a summary that cannot be read is said', async () => {
  const empty = await view({ 'get-unattended-state': { night: [], waits: [] }, 'get-morning-summary': () => Promise.reject(new Error('no summary')) });
  const frame = await empty.screen.frame();
  for (const words of [/No branch waits for a review/, /Nothing is handed over/, /No session waits/, /Nothing to tell/, /Error: no summary/]) assert.match(frame, words);
});

test('a queue the computer cannot read is said, not drawn', async () => {
  const { screen } = await view({ 'get-unattended-state': { error: 'The database is closed.' }, 'get-morning-summary': { error: 'No summary.' } });
  const frame = await screen.frame();
  assert.match(frame, /The database is closed\./);
  assert.match(frame, /No summary\./);
});

test('a long task leaves the list on a small screen', async () => {
  const long = night({ text: 'word '.repeat(400) });
  const link = engine({}, answers({ 'get-unattended-state': { night: [long], waits: [] } }));
  const screen = await renderView(viewIn(VIEWS, 'away.main'), {}, link, { width: 80, height: 24 });
  // The cursor is on it from the start.
  assert.match(await screen.frame(), /Sessions that wait/);
});

test('each kind of row says itself, and has its session or none', () => {
  const rows = awayRows({ night: [queued, night({ id: 'n4', status: 'failed', sessionId: 's4' })], waits: [wait()] }, [{ kind: 'review', text: 'A branch', sessionId: null }]);
  assert.deepEqual(
    rows.map((row) => sessionOfRow(row)),
    [null, null, null, null, 's4', null, 's2', null, null],
  );
  for (const row of rows) {
    assert.notEqual(awayText(row), '');
    assert.notEqual(listRow(row).title, '');
  }
});

test('from anywhere the palette has both, and the status line marks the branches to review', async () => {
  const link = engine({}, answers());
  const hosts = createHosts(link, 'away.main', {});
  const screen = await renderInShell(<AwayFront target={{ projectId: 'p1' }} />, hosts);
  const command = (id: string) =>
    hosts.stores.commands.offered
      .get()
      .flat()
      .find((one) => one.id === id);
  await screen.settle();
  assert.equal(hosts.stores.waiting.chips.get()['away']?.text, '1 to review');
  await screen.run(() => command('hand-over')?.run());
  assert.deepEqual(screen.place(), { viewId: 'away.hand-over', target: { projectId: 'p1' } });
  await screen.run(() => command('away')?.run());
  assert.equal(screen.place().viewId, 'away.main');
  await screen.run(() => hosts.stores.waiting.chips.get()['away']?.press());
  await screen.destroy();
});

test('with nothing to review there is no mark, and with no project in front none is handed over with it', async () => {
  const link = engine({}, answers({ 'get-unattended-state': { night: [], waits: [] } }));
  const hosts = createHosts(link, 'away.main', {});
  const screen = await renderInShell(<AwayFront target={{}} />, hosts);
  await screen.settle();
  assert.equal(hosts.stores.waiting.chips.get()['away'], undefined);
  const handOver = hosts.stores.commands.offered
    .get()
    .flat()
    .find((one) => one.id === 'hand-over');
  await screen.run(() => handOver?.run());
  assert.deepEqual(screen.place().target, {});
  await screen.destroy();
});
