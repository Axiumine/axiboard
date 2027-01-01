// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The settings of the unattended work, and the cards of the week and of the night on an agent's page.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { UnattendedSettings } from '@axiboard/shared/remote/dto-agents-unattended';
import { AwayCard } from '../../../src/views/away/card';
import { VIEWS } from '../../../src/views/away/index';
import { settingsOf, unattendedFields } from '../../../src/views/away/settings-model';
import { createHosts, renderInShell } from '../../support/render-view';
import { agent, engine } from '../agents/fixtures';
import { notice } from '../screen';
import { viewIn } from '../support/pick';
import { renderView } from '../support/screens';
import { night } from './fixtures';

const SETTINGS: UnattendedSettings = { reserveDay: 80, reserveNight: 0, nightFrom: '22:00', nightTo: '07:00', unread: 'hold', morningAt: '' };
const filled = { reserveDay: '80', reserveNight: '', nightFrom: '22:00', nightTo: '07:00', unread: 'start', morningAt: '08:30' };

test('what the form holds is read as settings, and what cannot be one says why', () => {
  assert.equal(unattendedFields(SETTINGS).length, 6);
  assert.deepEqual(settingsOf(filled), { settings: { reserveDay: 80, reserveNight: 0, nightFrom: '22:00', nightTo: '07:00', unread: 'start', morningAt: '08:30' } });
  assert.deepEqual(settingsOf({ ...filled, unread: 'hold', morningAt: '' }), { settings: { reserveDay: 80, reserveNight: 0, nightFrom: '22:00', nightTo: '07:00', unread: 'hold', morningAt: '' } });
  for (const wrong of [{ reserveDay: '101' }, { reserveNight: 'some' }]) assert.deepEqual(settingsOf({ ...filled, ...wrong }), { error: 'A percent is a number from 0 to 100.' });
  for (const wrong of [{ nightFrom: '25:00' }, { nightTo: '' }, { morningAt: '8' }]) assert.deepEqual(settingsOf({ ...filled, ...wrong }), { error: 'Write a time as HH:MM.' });
});

async function settings(over: Record<string, unknown> = {}) {
  const link = engine({}, { 'get-unattended-settings': SETTINGS, 'save-unattended-settings': SETTINGS, ...over });
  const screen = await renderView(viewIn(VIEWS, 'away.settings'), {}, link, { width: 120, height: 40 });
  return { link, screen };
}

test('the settings are saved with ctrl+s, and a wrong value is said and not sent', async () => {
  const { screen, link } = await settings();
  assert.match(await screen.frame(), /Stop automatic work by day at/);
  await screen.type('x');
  await screen.press('ctrl+s');
  assert.equal(notice(screen), 'A percent is a number from 0 to 100.');
  assert.equal(link.callsOf('save-unattended-settings').length, 0);
  await screen.press('backspace', 'ctrl+s');
  assert.equal(link.callsOf('save-unattended-settings').length, 1);
  assert.equal(notice(screen), 'Saved');
  await screen.press('ctrl+o');
  assert.equal(screen.place().viewId, 'away.main');
  await screen.press('escape');
});

test('a setting the computer refuses is said', async () => {
  const { screen } = await settings({ 'save-unattended-settings': { error: 'No.' } });
  await screen.press('ctrl+s');
  assert.equal(notice(screen), 'No.');
});

const USAGE = { tokens: 1200, costUsd: 1.5, isPartial: true, sessions: 1, weeklyTokens: 5000 };

async function card(over: Record<string, unknown> = {}, of = agent()) {
  const link = engine({}, { 'get-agent-usage': USAGE, 'get-unattended-state': { waits: [], night: [night(), night({ id: 'n2', status: 'review' }), night({ id: 'n3', status: 'failed' }), night({ id: 'n4', profileId: 'other' })] }, ...over });
  const screen = await renderInShell(<AwayCard agent={of} focused />, createHosts(link, 'agents.page', {}), { width: 100, height: 20 });
  return { link, screen };
}

test('the card says the week and what is handed over to this agent', async () => {
  const { screen } = await card();
  const frame = await screen.frame();
  for (const words of [/1,200 tokens of 5,000 · 1 session/, /At API prices about \$1\.50 \(some prices are not known\)/, /1 handed over, 1 to review, 1 stopped/]) assert.match(frame, words);
  await screen.press('h');
  assert.deepEqual(screen.place(), { viewId: 'away.hand-over', target: { focusOn: { agent: 'a1' } } });
  await screen.press('w');
  assert.equal(screen.place().viewId, 'away.main');
  await screen.destroy();
});

test('with no limit and no price it says neither, and one that cannot start is handed nothing', async () => {
  const { screen } = await card({ 'get-agent-usage': { ...USAGE, costUsd: null, weeklyTokens: 0 } }, agent({ approved: false }));
  const frame = await screen.frame();
  assert.match(frame, /1,200 tokens · 1 session/);
  assert.doesNotMatch(frame, /API prices| of /);
  await screen.press('h');
  assert.equal(screen.place().viewId, 'agents.page');
  await screen.destroy();
});

test('what cannot be read is said in its place', async () => {
  const { screen } = await card({ 'get-agent-usage': { error: 'The agent was deleted.' }, 'get-unattended-state': () => Promise.reject(new Error('no queue')) });
  const frame = await screen.frame();
  assert.match(frame, /The agent was deleted\./);
  assert.match(frame, /no queue/);
  await screen.destroy();
});

test('with a price that is whole, none is said to be unknown', async () => {
  const { screen } = await card({ 'get-agent-usage': { ...USAGE, isPartial: false } });
  assert.doesNotMatch(await screen.frame(), /not known/);
  await screen.destroy();
});
