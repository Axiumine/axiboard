// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/process-monitor.ts, the branches the other tests leave: every parser given nothing or a line that is cut short, a process that
// is its own parent, names that are missing, the footprints of processes that went, the disks and the memory of a computer that does
// not answer, a Claude process with no CLAUDE_CONFIG_DIR, and a stop where nothing is left or nothing can be signalled.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');

const { createProcessMonitor, parseCommandLines, parseDf, parseEnvironmentValue, parseFootprint, parseMeminfo, parseMountFlags, parsePsTable, parseVmStat, parseWindowsDisks, parseWindowsTable, collectTree, friendlyName, summarizeTree } = require(srcPaths.file('process-monitor'));

const PS = ['  100     1  20000   1.5 Ss   /bin/zsh', '  101   100 400000  12.3 S+   /Users/me/.local/bin/claude', '  102   101  80000   0.5 S    /usr/local/bin/node'].join('\n');

test('every parser answers nothing for no output at all', () => {
  assert.equal(parsePsTable(undefined).size, 0);
  assert.equal(parseWindowsTable(undefined).size, 0);
  assert.equal(parseCommandLines(undefined).size, 0);
  assert.equal(parseFootprint(undefined).size, 0);
  assert.equal(parseMountFlags(undefined).size, 0);
  assert.deepEqual(parseDf(undefined), []);
  assert.deepEqual(parseWindowsDisks(undefined), []);
  assert.equal(parseMeminfo(undefined), null);
  assert.equal(parseVmStat(undefined), null);
});

test('a Windows line that is cut short is skipped or counts no memory, and a drive without its size or its free space is not listed', () => {
  const table = parseWindowsTable('123\n7\t1\t\tIdle\r\n');
  assert.deepEqual([...table.keys()], [7]);
  assert.equal(table.get(7).rssBytes, 0);
  assert.deepEqual(parseWindowsDisks('C:\nD:\tData\t100\nE:\tBackup\t100\t40\n'), [{ name: 'Backup (E:)', mount: 'E:\\', totalBytes: 100, freeBytes: 40, primary: false }]);
});

test('vm_stat without the compressor line counts none of it', () => {
  const text = 'Mach Virtual Memory Statistics: (page size of 4096 bytes)\nAnonymous pages: 10.\nPages wired down: 5.\n';
  assert.equal(parseVmStat(text), 15 * 4096);
});

test('a process that is its own parent is the root of a tree of one, not a child of itself', () => {
  const table = parsePsTable('5 5 10 0.0 S /sbin/init\n6 5 20 0.0 S /bin/sh\n');
  assert.deepEqual(
    collectTree(table, 5).map(({ pid, depth }) => [pid, depth]),
    [
      [5, 0],
      [6, 1],
    ],
  );
});

test('a process with no name has none to show, and a Windows script path with no dot or slash is named after its file', () => {
  assert.equal(friendlyName(null, 'node server.js'), '');
  assert.equal(friendlyName(undefined, undefined), '');
  assert.equal(friendlyName('node.exe', 'node.exe C:\\work\\serve'), 'node serve');
  assert.equal(friendlyName('node', 'node C:\\serve'), 'node serve');
});

test('the environment of a line that does not start with the arguments is read whole, and a process with no memory adds none', () => {
  assert.equal(parseEnvironmentValue('HOME=/h CLAUDE_CONFIG_DIR=/c', 'claude --ide', 'CLAUDE_CONFIG_DIR'), '/c');
  assert.deepEqual(summarizeTree([{ cpu: 1.25 }, { rssBytes: 2048, cpu: null }]), { rssBytes: 2048, cpu: 1.3, processCount: 2 });
});

test('a monitor made with no options measures this computer', async () => {
  const monitor = createProcessMonitor();
  const memory = await monitor.systemMemory();
  assert.equal(memory.totalBytes, os.totalmem());
  assert.ok(memory.usedBytes >= 0 && memory.usedBytes <= memory.totalBytes);
});

test('the footprints of processes that are no longer there are forgotten', async () => {
  const asked = [];
  const monitor = createProcessMonitor({
    platform: 'darwin',
    exec: async (file, args) => {
      if (file === 'footprint') {
        asked.push(args.filter((arg, i) => args[i - 1] === '-p'));
        return args
          .filter((arg, i) => args[i - 1] === '-p')
          .map((pid) => `x [${pid}]: 64-bit    Footprint: 900 B (16384 bytes per page)`)
          .join('\n');
      }
      return args.includes('pid=,args=') ? '' : PS;
    },
  });
  assert.equal((await monitor.usage([{ pid: 101 }])).owners[0].rssBytes, 1800);
  assert.equal((await monitor.usage([{ pid: 102 }])).owners[0].rssBytes, 900);
  assert.equal((await monitor.usage([{ pid: 101 }])).owners[0].rssBytes, 1800);
  assert.deepEqual(asked, [['101', '102'], ['101']], 'the first one was read again once it had been left out: it was forgotten');
});

test('a Claude process without CLAUDE_CONFIG_DIR in its environment has none', async () => {
  const monitor = createProcessMonitor({
    platform: 'linux',
    exec: async () => PS,
    readFile: async () => 'HOME=/home/me\0CLAUDE_CONFIG_DIR=\0',
  });
  assert.equal(await monitor.claudeConfigDir(100), null);
  const unset = createProcessMonitor({ platform: 'linux', exec: async () => PS, readFile: async () => 'HOME=/home/me\0' });
  assert.equal(await unset.claudeConfigDir(100), null);
});

test('a computer whose disks cannot be listed has none, and a Mac with no /Volumes keeps the name of its startup disk', async (t) => {
  const failing = (platform) =>
    createProcessMonitor({
      platform,
      exec: async () => {
        throw new Error('no answer');
      },
    });
  assert.deepEqual(await failing('linux').disks({ home: '/home/me' }), []);
  assert.deepEqual(await failing('darwin').disks(), []);
  t.mock.method(fs.promises, 'readdir', async () => {
    throw new Error('ENOENT: no /Volumes');
  });
  const df = 'Filesystem 1024-blocks Used Available Capacity Mounted on\n/dev/disk3s1s1 100 40 60 40% /\n';
  const monitor = createProcessMonitor({ platform: 'darwin', exec: async (file) => (file === 'df' ? df : '') });
  assert.deepEqual(
    (await monitor.disks()).map((disk) => disk.name),
    ['Macintosh HD'],
  );
});

test('a computer that does not tell its memory in use gives what is not free', async () => {
  const mac = createProcessMonitor({
    platform: 'darwin',
    totalmem: () => 1000,
    freemem: () => 300,
    exec: async () => {
      throw new Error('vm_stat is not here');
    },
  });
  assert.deepEqual(await mac.systemMemory(), { totalBytes: 1000, usedBytes: 700 });
  const linux = createProcessMonitor({
    platform: 'linux',
    totalmem: () => 1000,
    freemem: () => 250,
    readFile: async () => {
      throw new Error('no /proc');
    },
  });
  assert.deepEqual(await linux.systemMemory(), { totalBytes: 1000, usedBytes: 750 });
});

test('stopping a process that is gone still stops, and processes that cannot be signalled are counted all the same', async () => {
  const signals = [];
  const monitor = createProcessMonitor({
    platform: 'linux',
    exec: async () => PS,
    kill: (pid, signal) => {
      signals.push([pid, signal]);
      throw new Error('EPERM');
    },
    sleep: async () => {},
  });
  let stops = 0;
  assert.deepEqual(
    await monitor.stopTree(999, () => {
      stops += 1;
    }),
    { ok: true, terminated: 0, killed: 0 },
  );
  assert.equal(stops, 1);
  assert.deepEqual(signals, []);
  assert.deepEqual(await monitor.stopTree(100, () => {}), { ok: true, terminated: 3, killed: 3 });
  assert.deepEqual(
    signals.map(([, signal]) => signal),
    ['SIGTERM', 'SIGTERM', 'SIGTERM', 'SIGKILL', 'SIGKILL', 'SIGKILL'],
  );
});
