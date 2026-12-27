// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createDesktopNotifications } = require(srcPaths.file('desktop-notifications'));

test('a notification the system cannot take back is forgotten all the same, and the next one is shown', () => {
  const made = [];
  class FakeNotification {
    static isSupported() {
      return true;
    }
    constructor(options) {
      this.options = options;
      this.shown = false;
      made.push(this);
    }
    on() {}
    show() {
      this.shown = true;
    }
    close() {
      throw new Error('already gone');
    }
  }
  const notifications = createDesktopNotifications({
    Notification: FakeNotification,
    enabled: () => true,
    open() {},
    log: {
      warn() {
        assert.fail('a close that fails is not logged');
      },
    },
  });
  notifications.show({ sessionId: 'a', title: 't', body: '1' });
  notifications.show({ sessionId: 'a', title: 't', body: '2' });
  assert.deepEqual(
    made.map((n) => [n.options.body, n.shown]),
    [
      ['1', true],
      ['2', true],
    ],
  );
  notifications.close('a');
  notifications.close('a');
});
