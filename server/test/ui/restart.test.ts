// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The restart into a new version: what is unsaved is asked about, and the process becomes the new program.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Restart } from '../../src/link/link';
import { createAppHosts } from '../../src/ui/app';
import { askedToRestart, becomeNew, type Replaceable } from '../../src/ui/restart';

const restart: Restart = { version: '2.0.0', launcher: '/made/up/current/bin/axiboard-server', goBack: 'sh go-back --back' };

/** A restart that is asked for, with what was done of it. */
function asked() {
  const done: string[] = [];
  return {
    done,
    ask: {
      version: '2.0.0',
      install: () => {
        done.push('install');
        return Promise.resolve(restart);
      },
      stay: () => {
        done.push('stay');
      },
    },
  };
}

/** The hosts of a window whose dialogs are answered at once. */
function windowWith(unsaved: string | null, reply: boolean) {
  const hosts = createAppHosts([]);
  const titles: string[] = [];
  const allows: boolean[] = [];
  hosts.unsaved.holders.add(() => unsaved);
  hosts.dialogs.asked.subscribe(() => {
    const [one] = hosts.dialogs.asked.get();
    if (one?.kind !== 'confirm') return;
    titles.push(`${one.title} ${one.text}`);
    allows.push(one.allows);
    queueMicrotask(() => one.answer(reply));
  });
  return { hosts, titles, allows };
}

test('with nothing unsaved the version is put in place at once', async () => {
  const { ask, done } = asked();
  const { hosts, titles } = windowWith(null, false);
  assert.equal(await askedToRestart(ask, hosts), restart);
  assert.deepEqual([done, titles], [['install'], []]);
});

test('what is unsaved is named and asked about, and kept on a no', async () => {
  const no = asked();
  const kept = windowWith('your edits of main.ts', false);
  assert.equal(await askedToRestart(no.ask, kept.hosts), null);
  assert.deepEqual(no.done, ['stay']);
  assert.deepEqual(kept.titles, ['Restart into Axiboard Server 2.0.0? Not saved: your edits of main.ts. It is lost if you restart.']);
  // A phone may have asked while the person types: a letter alone must not give this yes.
  assert.deepEqual(kept.allows, [true]);

  const yes = asked();
  assert.equal(await askedToRestart(yes.ask, windowWith('the note', true).hosts), restart);
  assert.deepEqual(yes.done, ['install']);
});

test('what gh said is asked about as plain text', async () => {
  const kept = windowWith(null, false);
  await askedToRestart({ ...asked().ask, unchecked: 'gh said: \u001b]0;title\u0007no\u001b[2J answer' }, kept.hosts);
  assert.deepEqual(kept.titles, ['Install 2.0.0 without the provenance check? gh said: no answer']);
});

test('a download whose provenance could not be checked takes a yes of its own', async () => {
  const no = asked();
  const kept = windowWith(null, false);
  assert.equal(await askedToRestart({ ...no.ask, unchecked: 'gh could not reach GitHub.' }, kept.hosts), null);
  assert.deepEqual([no.done, kept.titles, kept.allows], [['stay'], ['Install 2.0.0 without the provenance check? gh could not reach GitHub.'], [true]]);

  const yes = asked();
  const both = windowWith('the note', true);
  assert.equal(await askedToRestart({ ...yes.ask, unchecked: 'gh could not reach GitHub.' }, both.hosts), restart);
  assert.deepEqual([yes.done, both.titles.length], [['install'], 2]);
});

/** A process that keeps what is written and what it was asked to become. */
function processWith(execve?: Replaceable['execve']) {
  const out: string[] = [];
  const errors: string[] = [];
  const proc: Replaceable = { argv: ['node', 'axiboard-server', '--x'], execve, stdout: { write: (text) => out.push(text) }, stderr: { write: (text) => errors.push(text) } };
  return { proc, out, errors };
}

test('the program becomes the launcher of the new version, with its arguments and environment', () => {
  const calls: unknown[][] = [];
  const { proc, out } = processWith((...args) => calls.push(args));
  assert.equal(becomeNew(proc, { HOME: '/made/up' }, restart), 1);
  assert.deepEqual(calls, [[restart.launcher, [restart.launcher, '--x'], { HOME: '/made/up' }]]);
  assert.equal(out.join(''), 'Restarting into Axiboard Server 2.0.0. If it does not start, this goes back: sh go-back --back\n');
});

test('a new version that cannot be started says why, and how to run it', () => {
  const failing = processWith(() => {
    throw new Error('ENOENT');
  });
  assert.equal(becomeNew(failing.proc, {}, restart), 1);
  assert.equal(failing.errors.join(''), 'It could not be started: ENOENT\nStart axiboard-server again to run the new version.\n');

  const without = processWith();
  assert.equal(becomeNew(without.proc, {}, restart), 1);
  assert.equal(without.errors.join(''), 'Start axiboard-server again to run the new version.\n');
});
