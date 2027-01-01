// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A notification of the app goes to whoever listens, as the interface does, and to nobody once it stops.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as electron from '../../src/electron/index.ts';
import { onAlert } from '../../src/electron/notification.ts';

test('what the app shows is heard, until the listener stops', () => {
  const { Notification } = electron;
  assert.equal(Notification.isSupported(), true);
  const heard = [];
  const stop = onAlert((alert) => heard.push(alert));
  // What else Electron takes is left: a terminal has no icon and no sound of its own.
  const notification = new Notification({ title: 'Fix the login', body: 'Finished', silent: true });
  notification.on('click', () => assert.fail('a terminal tells of no click'));
  notification.show();
  notification.close();
  assert.deepEqual(heard, [{ title: 'Fix the login', body: 'Finished' }]);
  stop();
  notification.show();
  assert.equal(heard.length, 1);
});
