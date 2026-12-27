// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/process-monitor.ts, the rest: what its parsers make of output that is
// missing or has lines of another shape, a process that is its own parent, an
// interpreter named by a Windows path, memory and disks that cannot be read, a
// footprint cache that drops what has ended, and a tree that cannot be signalled.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const { createProcessMonitor, parseEnvironmentValue, parsePsTable, parseWindowsTable, parseCommandLines, parseFootprint, parseVmStat, parseMeminfo, parseDf, parseMountFlags, parseWindowsDisks, collectTree, friendlyName, summarizeTree } = require(srcPaths.file('process-monitor'));

const PS = ['    1     0   1000   0.0 Ss   /sbin/launchd', '  100     1  20000   1.5 Ss   /bin/zsh', '  101   100 400000  12.3 S+   /Users/me/.local/bin/claude', '  102   101  80000   0.5 S    /usr/local/bin/node'].join('\n');

test('no output at all gives an empty answer from every parser', () => {
  assert.equal(parsePsTable(undefined).size, 0);
  assert.equal(parseWindowsTable(null).size, 0);
  assert.equal(parseCommandLines(undefined).size, 0);
  assert.equal(parseFootprint(undefined).size, 0);
  assert.equal(parseVmStat(undefined), null);
  assert.equal(parseMeminfo(undefined), null);
  assert.deepEqual(parseDf(undefined), []);
  assert.equal(parseMountFlags(undefined).size, 0);
  assert.deepEqual(parseWindowsDisks(undefined), []);
});

test('a Windows line with a pid and nothing else is skipped, and a size that is no number is 0', () => {
  const table = parseWindowsTable('77\n78\t4\t\tnoname.exe\n79\t4\tabc\tbad size.exe\n');
  assert.deepEqual([...table.keys()], [78, 79]);
  assert.equal(table.get(78).rssBytes, 0);
  assert.equal(table.get(79).rssBytes, 0);
  assert.equal(table.get(79).name, 'bad size.exe');
});

test('a Windows drive line without a size or a free space, or without a drive, is skipped', () => {
  const lines = ['\tno drive\t10\t5', 'G:', 'D:\tdata\t100', 'E:\tdata\t100\tfree', 'F:\tdata\t200\t50'].join('\r\n');
  assert.deepEqual(
    parseWindowsDisks(lines, 'F:').map((disk) => [disk.mount, disk.primary]),
    [['F:\\', true]],
  );
});

test('vm_stat without the lines for purgeable and compressed pages counts none', () => {
  const out = ['Mach Virtual Memory Statistics: (page size of 4096 bytes)', 'Pages wired down: 10.', 'Anonymous pages: 30.'].join('\n');
  assert.equal(parseVmStat(out), (30 + 10) * 4096);
});

test('a process that is its own parent has no children, and a node run by a Windows path is named after the script', () => {
  const table = parsePsTable(`${PS}\n  500   500    100   0.0 S    /bin/loop\n`);
  assert.deepEqual(
    collectTree(table, 1).map((proc) => proc.pid),
    [1, 100, 101, 102],
  );
  assert.equal(collectTree(table, 500).length, 1);
  assert.equal(friendlyName('node.exe', 'node.exe C:\\tools\\run now'), 'node run');
  assert.equal(friendlyName('node', 'node server'), 'node');
  assert.equal(friendlyName(undefined, undefined), '');
  assert.equal(friendlyName(undefined, 'x y'), '');
  assert.equal(friendlyName('node', ''), 'node');
  assert.equal(friendlyName('node', null), 'node');
});

test('the environment of ps is read whole when it does not start with the arguments, and a process without a size counts none', () => {
  assert.equal(parseEnvironmentValue('HOME=/h CLAUDE_CONFIG_DIR=/x', 'claude --ide', 'CLAUDE_CONFIG_DIR'), '/x');
  assert.deepEqual(summarizeTree([{ cpu: 1 }, { rssBytes: 10 }, {}]), { rssBytes: 10, cpu: 1, processCount: 3 });
});

test("with no platform named the monitor takes this computer's", async () => {
  const monitor = createProcessMonitor({ exec: async () => (process.platform === 'win32' ? '9\t0\t1\tme.exe\r\n' : '    9     0     10   0.0 Ss   /bin/me\n') });
  assert.deepEqual([...(await monitor.snapshot()).keys()], [9]);
});

test('a footprint is read again for a process that came back after its entry was dropped with the ones that ended', async () => {
  const table = ['    1     0   1000   0.0 Ss   /sbin/launchd', '  100     1  20000   1.5 S    /bin/a', '  200     1  30000   1.5 S    /bin/b'].join('\n');
  const asked = [];
  const monitor = createProcessMonitor({
    platform: 'darwin',
    now: () => 1000,
    exec: async (file, args) => {
      if (file === 'footprint') {
        const pids = args.filter((_, i) => args[i - 1] === '-p');
        asked.push(pids.join(','));
        return pids.map((pid) => `x [${pid}]: 64-bit    Footprint: 5000 B (16384 bytes per page)`).join('\n');
      }
      return args.includes('pid=,args=') ? '' : table;
    },
  });
  await monitor.usage([{ pid: 100 }]);
  await monitor.usage([{ pid: 100 }]);
  assert.deepEqual(asked, ['100'], 'the second read comes from the cache');
  await monitor.usage([{ pid: 200 }]);
  await monitor.usage([{ pid: 100 }]);
  assert.deepEqual(asked, ['100', '200', '100'], 'the entry of 100 was dropped while 200 was the one measured');
});

test('on Linux a CLAUDE_CONFIG_DIR that is missing or empty in /proc is null', async () => {
  const monitorOf = (environ) => createProcessMonitor({ platform: 'linux', exec: async () => PS, readFile: async () => environ });
  assert.equal(await monitorOf('HOME=/home/me\0').claudeConfigDir(100), null);
  assert.equal(await monitorOf('CLAUDE_CONFIG_DIR=\0').claudeConfigDir(100), null);
});

test('disks that cannot be listed are none, and a Mac whose /Volumes cannot be read keeps the usual name of its startup disk', async (t) => {
  const failing = (platform) =>
    createProcessMonitor({
      platform,
      exec: async () => {
        throw new Error('no such tool');
      },
    });
  for (const platform of ['linux', 'darwin', 'win32']) assert.deepEqual(await failing(platform).disks({ paths: [], home: '/home/me' }), [], platform);
  t.mock.method(fs.promises, 'readdir', async () => {
    throw new Error('EACCES');
  });
  const df = ['Filesystem 1024-blocks Used Available Capacity Mounted on', '/dev/disk1s1 1000 400 600 40% /'].join('\n');
  const mac = createProcessMonitor({ platform: 'darwin', exec: async (file) => (file === 'df' ? df : '') });
  assert.deepEqual(
    (await mac.disks()).map((disk) => disk.name),
    ['Macintosh HD'],
  );
});

test('the memory in use falls back on what the system says is free when vm_stat or /proc/meminfo cannot be read', async () => {
  const total = 1000;
  const memory = (platform, exec, readFile) => createProcessMonitor({ platform, exec, readFile, totalmem: () => total, freemem: () => 400 }).systemMemory();
  const fail = async () => {
    throw new Error('unreadable');
  };
  assert.deepEqual(await memory('darwin', fail), { totalBytes: 1000, usedBytes: 600 });
  assert.deepEqual(await memory('linux', async () => '', fail), { totalBytes: 1000, usedBytes: 600 });
});

test('a stop with nothing of the tree left signals nobody, and a tree that cannot be signalled is still counted', async () => {
  const table = ['    1     0   1000   0.0 Ss   /sbin/launchd', '  100     1  20000   1.5 S    /bin/a', '  101   100  30000   1.5 S    /bin/b'].join('\n');
  let stopped = 0;
  const empty = createProcessMonitor({ platform: 'linux', exec: async () => table, sleep: async () => {}, kill: () => assert.fail('signalled') });
  assert.deepEqual(
    await empty.stopTree(555, () => {
      stopped += 1;
    }),
    { ok: true, terminated: 0, killed: 0 },
  );
  assert.equal(stopped, 1);
  const stuck = createProcessMonitor({
    platform: 'linux',
    exec: async () => table,
    sleep: async () => {},
    kill: () => {
      throw new Error('EPERM');
    },
  });
  assert.deepEqual(await stuck.stopTree(100, () => {}, { graceMs: 1, termMs: 1 }), { ok: true, terminated: 2, killed: 2 });
});
