// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What each of the first steps says of itself, as the desktop's list of steps does.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { agentsState, alertsState, markOf, phoneState, type Place } from '../../../src/views/first-steps/model';
import { alertRows } from '../../../src/views/first-steps/notifications-step';
import type { InstallationNow, PartNow } from '../../../src/views/installers/installation';
import { infoWith } from '../settings/fixtures';

const part = (id: string, state: 'ok' | 'fix' | null, isWaiting = false): PartNow => ({ part: { id, label: id }, row: state === null ? undefined : { id, label: id, state, text: '' }, isWaiting });

const now = (parts: readonly PartNow[], problem: string | null = null): InstallationNow => ({ parts, problem });

test('the agents: those that work, or why none is named', () => {
  assert.deepEqual(agentsState(now([part('claude', 'ok'), part('codex', 'fix'), part('opencode', 'ok')])), { line: 'claude, opencode', isSet: true });
  assert.deepEqual(agentsState(now([part('claude', 'fix')])), { line: 'None found', isSet: false });
  assert.equal(agentsState(now([part('claude', null, true)])).line, 'Checking…');
  assert.equal(agentsState(now([])).line, 'Checking…');
  assert.equal(agentsState(now([], 'No.')).line, 'Not checked');
});

test('the alerts: how many of them are on', () => {
  assert.deepEqual(alertsState(alertRows(infoWith())), { line: '3 of 3 on', isSet: true });
  assert.equal(alertsState(alertRows(infoWith({ notifyAttention: false, notifyFinished: false, notifyAgents: false }))).line, 'Off');
});

test('the phone: off, waiting, paired or not started', () => {
  const on = { enabled: true, running: true, port: 47210, error: null, clients: [], paired: 0 };
  const device = { id: 'd', name: 'Pixel', pairedAt: 0 };
  const line = (status: Parameters<typeof phoneState>[0]['status'], devices = [device], pairing = false) => phoneState({ status, devices, pairing }).line;
  assert.equal(line(undefined), '');
  assert.equal(line({ ...on, enabled: false }), 'Off');
  assert.equal(line({ ...on, running: false }), 'Off');
  assert.equal(line({ ...on, running: false, error: 'busy' }), 'Not started');
  assert.equal(line(on, [], true), 'Waiting for a phone');
  assert.equal(line(on, []), 'On, with no phone');
  assert.equal(line(on), 'Pixel');
  assert.equal(phoneState({ status: on, devices: [device], pairing: false }).isSet, true);
  assert.equal(phoneState({ status: on, devices: [], pairing: false }).isSet, false);
  assert.equal(phoneState({ status: undefined, devices: [device], pairing: false }).isSet, false);
});

test('the mark of a step: done, left out, or not decided', () => {
  const place: Place = { now: 'phone', seen: new Set(['agents', 'notifications', 'phone']) };
  const set = { line: '', isSet: true };
  const unset = { line: '', isSet: false };
  assert.equal(markOf('project', set, place), '·');
  assert.equal(markOf('agents', set, place), '✓');
  assert.equal(markOf('phone', unset, place), '·');
  assert.equal(markOf('notifications', unset, place), '–');
});
