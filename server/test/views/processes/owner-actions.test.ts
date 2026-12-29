// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { forceStopOwner, killProcess, stopOwner } from '../../../src/views/processes/owner-actions';
import { acting, called, fails, marks, owner, proc } from './support';

const asked = { owner: owner(), title: 'Fix it' };
const ref = { kind: 'session', id: 's1' };

describe('stop', () => {
  it('asks first, and does nothing on a no', async () => {
    const deps = acting({}, false);
    const { mark, said } = marks();
    assert.equal(await stopOwner(deps, asked, mark), false);
    assert.deepEqual([called(deps.link), said], [[], []]);
    assert.equal(deps.asked[0]?.title, 'Stop this session?');
    assert.equal(deps.asked[0].danger, true);
    assert.equal(deps.asked[0].yes, 'Stop');
  });

  it('marks it while the computer stops it', async () => {
    const deps = acting({ 'stop-owner': { ok: true } });
    const { mark, said } = marks();
    assert.equal(await stopOwner(deps, asked, mark), true);
    assert.deepEqual(called(deps.link), [['stop-owner', ref]]);
    assert.deepEqual(said, ['stopAsked session:s1 true', 'stopping session:s1 true', 'stopping session:s1 false']);
    assert.deepEqual(deps.notices, []);
  });

  it('says what failed', async () => {
    const refused = acting({ 'stop-owner': { ok: false, error: 'gone' } });
    await stopOwner(refused, asked, marks().mark);
    assert.deepEqual(refused.notices, ['error: Could not stop it: gone']);
    const thrown = acting({ 'stop-owner': fails('closed') });
    await stopOwner(thrown, asked, marks().mark);
    assert.deepEqual(thrown.notices, ['error: Could not stop it: closed']);
    const silent = acting({ 'stop-owner': { ok: false } });
    await stopOwner(silent, asked, marks().mark);
    assert.deepEqual(silent.notices, []);
  });
});

describe('force stop', () => {
  it('asks first', async () => {
    const no = acting({}, false);
    assert.equal(await forceStopOwner(no, asked), false);
    assert.deepEqual(called(no.link), []);
    const yes = acting({ 'force-stop-owner': null });
    assert.equal(await forceStopOwner(yes, asked), true);
    assert.deepEqual(called(yes.link), [['force-stop-owner', ref]]);
    assert.equal(yes.asked[0]?.title, 'Force kill?');
  });

  it('says what failed', async () => {
    const deps = acting({ 'force-stop-owner': fails('closed') });
    await forceStopOwner(deps, asked);
    assert.deepEqual(deps.notices, ['error: Could not kill it: closed']);
  });
});

describe('kill one process', () => {
  it('asks first', async () => {
    const no = acting({}, false);
    assert.equal(await killProcess(no, { owner: owner(), proc: proc(), force: false }, marks().mark), false);
    assert.deepEqual(called(no.link), []);
    assert.equal(no.asked[0]?.title, 'End this process?');
  });

  it('remembers what was told to end, so the next step is Force kill', async () => {
    const deps = acting({ 'kill-owned-process': { ok: true } });
    const { mark, said } = marks();
    assert.equal(await killProcess(deps, { owner: owner(), proc: proc(), force: true }, mark), true);
    assert.deepEqual(called(deps.link), [['kill-owned-process', ref, 101, true]]);
    assert.deepEqual(said, ['killAsked session:s1#101 true']);
    assert.equal(deps.asked[0]?.title, 'Still running');
  });

  it('marks nothing when it was not ended', async () => {
    for (const answer of [{ ok: false, error: 'denied' }, null, fails('closed')]) {
      const deps = acting({ 'kill-owned-process': answer });
      const { mark, said } = marks();
      assert.equal(await killProcess(deps, { owner: owner(), proc: proc(), force: false }, mark), false);
      assert.deepEqual(said, []);
      assert.equal(deps.notices.length, answer === null ? 0 : 1);
    }
  });
});
