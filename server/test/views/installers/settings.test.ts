// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { DeviceInstallers } from '@axiboard/shared/remote/dto-installers';
import { RESTORE_ID, settingChange, settingPick, settingRows } from '../../../src/views/installers/settings';

const data: DeviceInstallers = { installers: [], runs: {}, settings: { confirm: true, scope: 'user', engine: 'session', timeoutMin: 45 }, changedDefaults: 0, clis: ['claude', 'codex'] };

test('a row per setting with its value, one set elsewhere too', () => {
  assert.deepEqual(
    settingRows(data).map(({ detail }) => detail),
    ['On', 'For me, in every project', "The session's CLI", '45 min', 'The default one', undefined, '0 of your own'],
  );
  const changed = { ...data, settings: { ...data.settings, confirm: false }, changedDefaults: 1 };
  assert.equal(settingRows(changed)[0]?.detail, 'Off');
  assert.equal(settingRows(changed).at(-1)?.id, RESTORE_ID);
  assert.equal(settingRows({ ...data, settings: { ...data.settings, template: 'Get {{url}}' } })[4]?.detail, 'Yours');
});

test('what each pick offers', () => {
  const offered = (id: string) => settingPick(data, id)?.choices.map((choice) => choice.id);
  assert.deepEqual(offered('confirm'), ['on', 'off']);
  assert.deepEqual(offered('scope'), ['recommended', 'user', 'project']);
  assert.deepEqual(offered('engine'), ['session', 'claude', 'codex']);
  assert.deepEqual(offered('timeoutMin'), ['5', '15', '30', '60']);
  assert.deepEqual(
    ['confirm', 'scope', 'engine', 'timeoutMin'].map((id) => settingPick(data, id)?.initial),
    ['on', 'user', 'session', '45'],
  );
  assert.equal(settingPick({ ...data, settings: { ...data.settings, confirm: false } }, 'confirm')?.initial, 'off');
  assert.equal(settingPick(data, RESTORE_ID), null);
});

test('what a pick saves', () => {
  assert.deepEqual(settingChange('confirm', 'off'), { confirm: false });
  assert.deepEqual(settingChange('scope', 'project'), { scope: 'project' });
  assert.deepEqual(settingChange('scope', 'nowhere'), {});
  assert.deepEqual(settingChange('engine', 'codex'), { engine: 'codex' });
  assert.deepEqual(settingChange('engine', 'other'), {});
  assert.deepEqual(settingChange('timeoutMin', '30'), { timeoutMin: 30 });
  assert.deepEqual(settingChange(RESTORE_ID, 'x'), {});
});
