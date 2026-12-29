// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The "…" of a run and the changes of GitHub Actions, without drawing them.
import type { Run } from '@axiboard/shared/remote/dto-actions';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Dialogs } from '../../../src/ui/contract';
import { askedEdit, editActions, stateOf } from '../../../src/views/github/actions-data';
import { runActions, type RunMenu, type RunPlaces } from '../../../src/views/github/run-actions';
import { harness, type Said } from '../../support/forges';
import { run, SITE } from './fixtures';

const DONE_ANSWER = { 'edit-actions': { ok: true, kind: 'rerun', message: 'Done' } };

/** Opens the menu of a run and chooses the entry of this title, or leaves it. */
async function open(one: Run, title: string | null, options: Partial<RunMenu> = {}, said: readonly Said[] = []) {
  const h = harness(DONE_ANSWER, said);
  const offered: string[] = [];
  const files: string[][] = [];
  const pick: Dialogs['pick'] = ({ choices }) => {
    offered.push(...choices.map((choice) => choice.title));
    return Promise.resolve(choices.find((choice) => choice.title === title)?.id ?? null);
  };
  const places: RunPlaces = { file: (path, ref) => files.push([path, ref]) };
  await runActions({ ...h, dialogs: { ...h.dialogs, pick } }, one, { canWrite: true, places, ...options });
  const params = h.link.callsOf('edit-actions').map((call) => call[2]);
  return { offered, files, params, copied: h.copied, asked: h.asked };
}

test('a state is a mark, a colour and a word', () => {
  const good = stateOf({ status: 'completed', conclusion: 'success' });
  assert.deepEqual([good.mark, good.tone, good.label.length > 0], ['✓', 'ok', true]);
  assert.equal(stateOf({ status: 'completed', conclusion: 'failure' }).mark, '✕');
  assert.equal(stateOf({ status: 'in_progress' }).tone, 'warning');
});

test('a change goes to the repository, with the remote chosen for it', async () => {
  const h = harness(DONE_ANSWER);
  assert.equal(await editActions({ ...h, ref: { ...h.ref, remote: 'upstream' } }, { kind: 'rerun', runId: 11 }), true);
  assert.deepEqual(h.link.callsOf('edit-actions'), [['p1', '/work/repo', { remote: 'upstream', kind: 'rerun', runId: 11 }]]);
  assert.deepEqual(h.sent[0], { done: 'Done.', failed: 'GitHub did not do it.', answer: DONE_ANSWER['edit-actions'] });
});

test('what cannot be undone is sent only after a yes', async () => {
  const asked = { title: 'Delete?', text: 'Gone for good.', yes: 'Delete' };
  const no = harness(DONE_ANSWER, [false]);
  assert.equal(await askedEdit(no, asked, { kind: 'delete-run', runId: 11 }), false);
  assert.equal(no.link.calls.length, 0);
  const yes = harness(DONE_ANSWER, [true]);
  assert.equal(await askedEdit(yes, asked, { kind: 'delete-run', runId: 11 }), true);
  assert.equal(yes.link.calls.length, 1);
});

test('a failed run offers its file, both re-runs, its address and its deletion', async () => {
  const failed = run({ conclusion: 'failure' });
  const view = await open(failed, 'View workflow file');
  assert.deepEqual(view.offered, ['View workflow file', 'Re-run all jobs', 'Re-run failed jobs', 'Copy the address', 'Delete workflow run']);
  assert.deepEqual(view.files, [['.github/workflows/ci.yml', 'abcdef1234567890']]);
  const all = await open(failed, 'Re-run all jobs', {}, [true]);
  assert.deepEqual(all.params, [{ kind: 'rerun', runId: 11 }]);
  assert.equal(all.asked[0]?.text, "CI #7: every job runs again, with the run's commit and ref.");
  assert.deepEqual((await open(failed, 'Re-run all jobs', {}, [false])).params, []);
  assert.deepEqual((await open(failed, 'Re-run failed jobs', {}, [true])).params, [{ kind: 'rerun', runId: 11, failedOnly: true }]);
  assert.deepEqual((await open(failed, 'Re-run failed jobs', {}, [false])).params, []);
  assert.deepEqual((await open(failed, 'Copy the address')).copied, [`${SITE}/actions/runs/11`]);
  assert.deepEqual((await open(failed, 'Delete workflow run', {}, [true])).params, [{ kind: 'delete-run', runId: 11 }]);
  assert.deepEqual((await open(failed, 'Delete workflow run', {}, [false])).params, []);
  assert.deepEqual((await open(failed, null)).params, []);
});

test('a running run is cancelled after a yes, and a fork run is approved', async () => {
  const running = await open(run({ status: 'in_progress', conclusion: null }), 'Cancel run', {}, [true]);
  assert.deepEqual(running.offered, ['View workflow file', 'Cancel run', 'Copy the address']);
  assert.deepEqual(running.params, [{ kind: 'cancel', runId: 11 }]);
  assert.equal(running.asked[0]?.text, 'Cancel CI #7?');
  const fork = await open(run({ conclusion: 'action_required' }), 'Approve and run', {}, [true]);
  assert.deepEqual(fork.params, [{ kind: 'approve-fork', runId: 11 }]);
});

test('the page of a run offers more: force cancel, debug logging and the logs', async () => {
  const going = run({ status: 'in_progress', conclusion: null });
  assert.deepEqual((await open(going, 'Force cancel workflow', { onPage: true }, [true])).params, [{ kind: 'force-cancel', runId: 11 }]);
  assert.deepEqual((await open(run(), 'Re-run all jobs with debug logging', { onPage: true }, [true])).params, [{ kind: 'rerun', runId: 11, debug: true }]);
  assert.deepEqual((await open(run(), 'Delete all logs', { onPage: true }, [true])).params, [{ kind: 'delete-logs', runId: 11 }]);
});

test('without the right to write there is only what reads, and the entries given come last', async () => {
  let ran = 0;
  const more = [
    {
      title: 'Extra',
      run: () => {
        ran += 1;
      },
    },
  ];
  const read = await open(run(), 'Extra', { canWrite: false, onPage: true, more });
  assert.deepEqual(read.offered, ['View workflow file', 'Copy the address', 'Extra']);
  assert.equal(ran, 1);
});
