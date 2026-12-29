// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Task Manager's words and figures, as the phone app and Axiboard Server show them (shared/src/process-usage.ts).
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');

const usage = require(srcPaths.file('shared/src/process-usage'));

const MB = 1024 ** 2;
const GB = 1024 ** 3;

const owner = (patch) => ({ kind: 'session', id: 's1', pid: 100, type: 'cli', runtime: 'claude', projectPath: '/code/acme/app', startedAt: null, stopRequested: false, rssBytes: 0, cpu: 0, processCount: 1, processes: [], found: true, ...patch });

describe('names', () => {
  const sessions = new Map([
    ['s1', { sessionId: 's1', projectPath: '/code/acme/app', name: null, aiTitle: 'Fix the  <b>login</b>' }],
    ['s2', { sessionId: 's2', projectPath: '/code/acme/app', name: 'Mine' }],
    ['s3', { sessionId: 's3', projectPath: '/code/acme/app', summary: 'Summed up' }],
    ['s4', { sessionId: 's4', projectPath: '/code/acme/app' }],
  ]);

  it('names a session as the list does, else by what it is', () => {
    assert.equal(usage.ownerTitle(owner({}), sessions), 'Fix the login');
    assert.equal(usage.ownerTitle(owner({ id: 's2' }), sessions), 'Mine');
    assert.equal(usage.ownerTitle(owner({ id: 's3' }), sessions), 'Summed up');
    assert.equal(usage.ownerTitle(owner({ id: 's4' }), sessions), 'Claude session');
    assert.equal(usage.ownerTitle(owner({ id: 'other', runtime: 'codex' }), sessions), 'Codex session');
    assert.equal(usage.ownerTitle(owner({ id: 'other', type: 'terminal' }), sessions), 'Terminal');
    assert.equal(usage.ownerTitle(owner({ kind: 'task', type: 'task', label: 'dev server' }), sessions), 'dev server');
    assert.equal(usage.ownerTitle(owner({ kind: 'task', type: 'task' }), sessions), 'Task');
  });

  it('says what it is, where and its pid', () => {
    assert.equal(usage.kindLabel(owner({ runtime: null })), 'Claude');
    assert.equal(usage.kindLabel(owner({ kind: 'task', type: 'task' })), 'Task');
    assert.equal(usage.ownerSubtitle(owner({})), 'Claude · acme/app · PID 100');
    assert.equal(usage.ownerSubtitle(owner({ type: 'terminal', projectPath: null, pid: null })), 'Terminal');
  });

  it('collects the sessions of every folder by id', () => {
    const map = usage.sessionsById([{ sessions: [{ sessionId: 'a', projectPath: '/a' }] }, { sessions: [{ sessionId: 'b', projectPath: '/b' }] }]);
    assert.deepEqual([...map.keys()], ['a', 'b']);
    assert.equal(usage.sessionsById(undefined).size, 0);
  });
});

describe('owner references', () => {
  it('send back only what names the owner', () => {
    assert.deepEqual(usage.ownerRef(owner({ rssBytes: 5 })), { kind: 'session', id: 's1' });
    assert.deepEqual(usage.ownerRef(owner({ kind: 'task', projectPath: '/code/app', label: 'dev' })), { kind: 'task', projectPath: '/code/app', label: 'dev' });
    assert.deepEqual(usage.ownerRef(owner({ kind: 'task', projectPath: null })), { kind: 'task', projectPath: '', label: '' });
  });

  it('key sessions, tasks and their processes apart', () => {
    assert.equal(usage.ownerKey(owner({})), 'session:s1');
    assert.equal(usage.ownerKey(owner({ kind: 'task', projectPath: '/p', label: 'dev' })), 'task:/p|dev');
    assert.equal(usage.killKey(owner({}), 7), 'session:s1#7');
  });
});

describe('figures', () => {
  it('writes CPU and the share of installed memory', () => {
    assert.equal(usage.formatCpu(null), '—');
    assert.equal(usage.formatCpu(undefined), '—');
    assert.equal(usage.formatCpu(3.14), '3.1%');
    assert.equal(usage.formatCpu(42.6), '43%');
    assert.equal(usage.formatShare(GB, 16 * GB), '6.3% of RAM');
    assert.equal(usage.formatShare(4 * GB, 16 * GB), '25% of RAM');
    assert.equal(usage.formatShare(GB, 0), '');
  });

  it('writes how long it has been running', () => {
    const now = Date.parse('2026-11-13T12:00:00Z');
    assert.equal(usage.formatUptime(null, now), '—');
    assert.equal(usage.formatUptime(now - 20_000, now), '<1m');
    assert.equal(usage.formatUptime(now - 42 * 60_000, now), '42m');
    assert.equal(usage.formatUptime(now - (3 * 60 + 5) * 60_000, now), '3h 05m');
    assert.equal(usage.formatUptime(now - 52 * 60 * 60_000, now), '2d 4h');
  });

  it('draws bars against the heaviest row, never invisible', () => {
    assert.equal(usage.barShare(50, 100), 0.5);
    assert.equal(usage.barShare(0, 100), 0.015);
    assert.equal(usage.barShare(5, 0), 0);
  });

  it('refreshes every 3 s, 6 s on Windows', () => {
    assert.equal(usage.refreshInterval('darwin'), 3000);
    assert.equal(usage.refreshInterval('win32'), 6000);
    assert.equal(usage.refreshInterval(undefined), 3000);
  });

  it('has the formatters of the ring', () => {
    assert.equal(usage.formatBytes(344 * MB), '344 MB');
    assert.equal(usage.formatDisk(512 * GB, 'win32'), '512 GB');
    assert.equal(usage.formatPercent(GB, 16 * GB), '6.3%');
    assert.equal(usage.memoryLevel(2 * GB), 'high');
    assert.equal(usage.diskFill({ totalBytes: 100, freeBytes: 15 }).level, 'mid');
  });
});

describe('the memory figures', () => {
  const app = { rssBytes: GB, cpu: 1, processCount: 6 };
  const owners = [owner({ rssBytes: 3 * GB, processCount: 4 }), owner({ id: 's2', rssBytes: GB, processCount: 2 }), owner({ kind: 'task', rssBytes: GB, processCount: 1 })];

  it('gives the memory installed, in use and Axiboard’s with its sessions', () => {
    const summary = usage.memorySummary({ totalMemBytes: 32 * GB, usedMemBytes: 27 * GB, app, axiboard: { rssBytes: 6 * GB, processCount: 13 }, owners });
    assert.deepEqual([summary.installed, summary.used, summary.free, summary.ours, summary.appBytes, summary.ownersBytes, summary.processCount], [32 * GB, 27 * GB, 5 * GB, 6 * GB, GB, 5 * GB, 13]);
    assert.equal(summary.running, '2 sessions, 1 task');
    assert.equal(summary.usedShare, 27 / 32);
    assert.equal(summary.oursShare, 6 / 32);
  });

  it('adds the app and the sessions up itself from a desktop that does not', () => {
    const summary = usage.memorySummary({ totalMemBytes: 8 * GB, app, owners: [owners[0]] });
    assert.deepEqual([summary.used, summary.free, summary.usedShare, summary.running], [null, null, 0, '1 session']);
    const none = usage.memorySummary({ totalMemBytes: 0, app, owners: [owners[2], owners[2]] });
    assert.deepEqual([none.oursShare, none.running], [0, '0 sessions, 2 tasks']);
  });

  it('says what each part takes', () => {
    const known = { totalMemBytes: 32 * GB, usedMemBytes: 27 * GB, app, owners };
    assert.equal(usage.memoryHint(known), 'app 1.00 GB · 2 sessions, 1 task 5.00 GB · 13 processes · 5.00 GB free · app CPU 1.0%');
    assert.doesNotMatch(usage.memoryHint({ totalMemBytes: 32 * GB, app, owners }), /free/);
  });
});

describe('words', () => {
  it('says what the numbers are', () => {
    assert.match(usage.measureNote('footprint'), /Activity Monitor/);
    assert.match(usage.measureNote('working-set'), /working set/);
    assert.match(usage.measureNote(undefined), /RSS/);
    assert.equal(usage.usageNotes(undefined).length, 1);
    assert.match(usage.usageNotes({ platform: 'win32', memoryMeasure: 'working-set' })[1], /not measured on Windows/);
  });

  it('counts processes, and says the ones not listed', () => {
    assert.equal(usage.processCountText(1), '1 process');
    assert.equal(usage.processCountText(3), '3 processes');
    assert.equal(usage.hiddenProcessesText([{ rssBytes: MB }]), '…and 1 more process, 1 MB in all.');
    assert.equal(usage.hiddenProcessesText([{ rssBytes: MB }, { rssBytes: MB }]), '…and 2 more processes, 2 MB in all.');
    assert.equal(usage.MAX_PROCESS_ROWS, 40);
  });

  it('asks before a session or a task is ended', () => {
    const asked = usage.stopQuestion({ kind: 'session', rssBytes: GB, processCount: 2 }, 'Fix it');
    assert.deepEqual(asked, { title: 'Stop this session?', text: '“Fix it” uses 1.00 GB across 2 processes. All of them are ended, including any started in the background.', yes: 'Stop' });
    assert.equal(usage.stopQuestion({ kind: 'task', rssBytes: GB, processCount: 1 }, 'dev').title, 'Stop this task?');
    assert.deepEqual(usage.forceStopQuestion('dev'), { title: 'Force kill?', text: 'Every process of “dev” gets SIGKILL right away: anything unsaved in them is lost.', yes: 'Force kill' });
  });

  it('asks before one process is ended, and again when it is still there', () => {
    const proc = { label: 'node cli.js', name: 'node', pid: 7, rssBytes: MB };
    assert.deepEqual(usage.killQuestion({ kind: 'session' }, proc, false), { title: 'End this process?', text: '“node cli.js” (PID 7) uses 1 MB. The session keeps running; only this process ends.', yes: 'Kill' });
    assert.match(usage.killQuestion({ kind: 'task' }, { ...proc, label: '' }, false).text, /“node” .*The task keeps running/);
    assert.deepEqual(usage.killQuestion({ kind: 'task' }, proc, true), { title: 'Still running', text: '“node cli.js” (PID 7) is still running. Send SIGKILL?', yes: 'Force kill' });
  });

  it('says how long ago', () => {
    const now = 10 * 3_600_000;
    assert.equal(usage.agoText(now, now), 'just now');
    assert.equal(usage.agoText(now - 12 * 60_000, now), '12 min ago');
    assert.equal(usage.agoText(now - 2 * 3_600_000, now), '2 h ago');
  });
});

describe('task output', () => {
  it('drops escape sequences and keeps the last state of a redrawn line', () => {
    const raw = '\x1b[32mready\x1b[0m in 120 ms\r\n\x1b]0;vite\x07building 10%\rbuilding 100%\r\ndone\x07\n';
    assert.equal(usage.plainOutput(raw), 'ready in 120 ms\nbuilding 100%\ndone\n');
    assert.equal(usage.plainOutput(null), '');
  });

  it('drops a title however it ends, and keeps the tabs', () => {
    assert.equal(usage.plainOutput('\x1b]0;title\x1b\\ok'), 'ok');
    assert.equal(usage.plainOutput('\x1b]open\x1bMx\ttab\x7f'), 'openx\ttab');
    assert.equal(usage.plainOutput('\x1b]open'), 'open');
  });

  it('keeps only the end of a long output', () => {
    assert.equal(usage.plainOutput('abcdefghij', 4), 'ghij');
  });

  it('says how a run stands', () => {
    const base = { running: false, stopRequested: false, exitCode: null, signal: null, error: null, state: 'idle' };
    assert.equal(usage.runStateLabel({ ...base, running: true }), 'running');
    assert.equal(usage.runStateLabel({ ...base, running: true, stopRequested: true }), 'stopping…');
    assert.equal(usage.runStateLabel({ ...base, exitCode: 0 }), 'exited 0');
    assert.equal(usage.runStateLabel({ ...base, signal: 'SIGTERM' }), 'killed (SIGTERM)');
    assert.equal(usage.runStateLabel({ ...base, error: 'spawn ENOENT' }), 'failed: spawn ENOENT');
    assert.equal(usage.runStateLabel(base), 'idle');
    assert.equal(usage.runStateLabel({ ...base, state: '' }), 'not running');
  });
});
