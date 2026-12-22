// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The factory engine on fakes with a merge queue the test drives, for test/factory-engine-queue.test.js.
const paths = require('./paths');
const { createRig, HEAD } = require('./factory-engine-rig');

/** @type {typeof import('../src/main/merge-queue/engine')} */
const { QueueError } = require(paths.file('src/main/merge-queue/engine'));

const PR = { number: 7, url: 'https://example.test/pull/7' };
const MERGING = { stage: 'merging', level: 'merge', round: 1, worktree: '/wt/job', branch: 'job/001-job', pr: PR };
const NEXT = 'b'.repeat(40);
const LANDED = 'c'.repeat(40);
const RECORD = { commit: HEAD, entry: 'e1', tests: 0 };
const WAITING = { ...MERGING, waitsFor: 'queue', recovery: { queued: RECORD } };
const reference = (id) => `axiboard://factory/p1/${id}`;

const entry = (over = {}) => ({ id: 'e1', state: 'queued', reason: null, summary: null, commit: HEAD, submittedBy: 'factory', session: reference('001-job'), landedCommit: null, ...over });

/** A rig whose project has a queue the test drives: `q.on` null is a queue that is off. */
function rig({ state = {}, queue = true } = {}) {
  const q = {
    on: { target: 'main', strategy: 'merge', gaveUp: null, ...state }, target: 'main', entries: [], events: [], cards: [],
    submitted: [], cancelled: [], failSubmit: null, failCancel: null, ids: 0, head: HEAD, merge: 'CLEAN',
    pr: { state: 'OPEN', mergeCommit: null },
  };
  const engine = {
    status: async () => ({ targetBranch: q.target, entries: q.entries.map((one) => ({ ...one })) }),
    submit: async (folder, request) => {
      if (q.failSubmit) throw q.failSubmit;
      q.submitted.push({ folder, ...request });
      q.ids += 1;
      const made = entry({ id: `e${q.ids}`, commit: q.head, session: request.session, submittedBy: request.owner });
      q.entries.push(made);
      return { id: made.id, name: made.id, commit: made.commit, overlaps: [] };
    },
    cancel: async (_folder, id) => {
      const found = q.entries.find((one) => one.id === id);
      if (q.failCancel || !found || found.state === 'landed' || found.state === 'verifying') throw q.failCancel ?? new QueueError('refused', 'no');
      q.entries = q.entries.filter((one) => one !== found);
      q.cancelled.push(id);
      q.events.push({ kind: 'cancelled', entryId: id, commit: found.commit });
    },
    events: async () => q.events,
    failures: async () => q.cards,
  };
  const h = createRig(queue ? { queue: { engine, of: async () => q.on } } : {});
  h.enable({ level: 'merge', mergeConsentAt: '2026-12-01T00:00:00.000Z' });
  Object.assign(h.deps.gitOps, {
    head: async () => q.head,
    resolveRef: async (_dir, ref) => (ref.startsWith('refs/remotes/') ? 'r1' : q.head),
  });
  Object.assign(h.deps.github, {
    prView: async () => ({ number: 7, url: PR.url, isDraft: false, headRefOid: q.head, baseRefName: 'main', mergeable: 'MERGEABLE', ...q.pr }),
    prChecks: async () => ({ state: 'pass', commit: q.head, failed: [] }),
    mergeState: async () => q.merge,
  });
  /** Lets the time of one look pass, then ticks to the end. */
  const later = async (ms = 20_000) => { h.clock.t += ms; await h.settle(); await h.settle(); };
  /** Builder stages wait for quota: a job sent back stays in build. */
  const holdBuilder = () => { h.state.quota = () => ({ sessionPercent: 99, weekPercent: 10, resetsAt: null, pausedBy: 'quota' }); };
  return { h, q, later, holdBuilder, get: (id = '001-job') => h.get(id) };
}

/** A job that waits in the queue for an entry that is there. */
function waiting(options, over = {}, extra = {}) {
  const made = rig(options);
  made.q.entries.push(entry(over));
  made.h.job({ ...WAITING, ...extra });
  return made;
}

module.exports = { rig, waiting, entry, reference, QueueError, HEAD, NEXT, LANDED, MERGING, RECORD, WAITING };
