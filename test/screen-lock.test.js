// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Whether the screen is locked (src/main/screen/lock.ts).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');

const { canTellLock, screenLock } = require(srcPaths.file('src/main/screen/lock'));

function lock({ platform = 'linux', state = 'active', hint = 'no', env = {} } = {}) {
  const asked = [];
  const run = (program, args) => { asked.push([program, ...args]); return hint === null ? Promise.reject(new Error('no loginctl')) : Promise.resolve({ stdout: `${hint}\n` }); };
  return { asked, isLocked: screenLock({ platform, env, powerMonitor: { getSystemIdleState: () => state }, run }), canTell: canTellLock({ platform, env, run }) };
}

test('what the system says of itself is enough', async () => {
  for (const platform of ['darwin', 'win32', 'linux']) {
    const { asked, isLocked } = lock({ platform, state: 'locked' });
    assert.equal(await isLocked(), true);
    assert.deepEqual(asked, []);
  }
  const { asked, isLocked } = lock({ platform: 'darwin' });
  assert.equal(await isLocked(), false);
  assert.deepEqual(asked, []);
});

test('on Linux the desktop says it to the login service', async () => {
  assert.equal(await lock({ hint: 'yes' }).isLocked(), true);
  assert.equal(await lock({ hint: 'no' }).isLocked(), false);
  const { asked, isLocked } = lock({ env: { XDG_SESSION_ID: '3' } });
  await isLocked();
  assert.deepEqual(asked, [['loginctl', 'show-session', '3', '--property=LockedHint', '--value']]);
  const unnamed = lock();
  await unnamed.isLocked();
  assert.equal(unnamed.asked[0][2], 'auto');
});

test('without a login service there is only what the system said', async () => {
  assert.equal(await lock({ hint: null }).isLocked(), false);
});

test('whether a lock would be known is known too', async () => {
  for (const [options, wanted] of [[{ hint: 'no' }, true], [{ hint: 'yes' }, true], [{ hint: null }, false], [{ hint: '' }, false], [{ platform: 'darwin', hint: null }, true], [{ platform: 'win32', hint: null }, true]]) {
    assert.equal(await lock(options).canTell(), wanted, JSON.stringify(options));
  }
});
