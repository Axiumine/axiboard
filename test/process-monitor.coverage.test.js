// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The paths of src/main/process-monitor.ts that test/process-monitor.test.js leaves out: the real `ps` and `df` (the default
// exec), the Windows queries for the process table and the command lines, the Mac's disks with its /Volumes, a process
// that cannot be signalled, and an environment that cannot be read.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');

const { createProcessMonitor, parseEnvironmentValue } = require(srcPaths.file('process-monitor'));

const WINDOWS_TABLE = '4\t0\t1024\tSystem\r\n900\t4\t4096\tclaude.exe\r\n901\t900\t2048\tnode.exe\r\n';

test('the default exec runs the real ps: the process table has this process, and a failing df still tells what it printed', async () => {
  const monitor = createProcessMonitor({ platform: 'linux' });
  const table = await monitor.snapshot();
  assert.ok(table.has(process.pid), 'this process is in the table');
  const disks = await monitor.disks({ paths: ['/no/such/folder/for/this/test'], home: os.tmpdir() });
  assert.ok(disks.length >= 1);
  assert.equal(disks[0].primary, true);
});

test('Windows: the table and the command lines come from PowerShell, and a query that fails leaves the lines empty', async () => {
  const calls = [];
  const monitor = createProcessMonitor({
    platform: 'win32',
    exec: async (file, args) => {
      const script = args.at(-1);
      calls.push([file, script.includes('-Filter') ? 'lines' : 'table']);
      if (script.includes('-Filter')) return '900 C:\\Tools\\claude.exe --ide\r\n';
      return WINDOWS_TABLE;
    },
  });
  const result = await monitor.measure([{ id: 'a', pid: 900 }]);
  assert.deepEqual(calls, [
    ['powershell.exe', 'table'],
    ['powershell.exe', 'lines'],
  ]);
  assert.equal(result[0].processCount, 2);
  assert.equal(result[0].processes[0].command, 'C:\\Tools\\claude.exe --ide');

  const failing = createProcessMonitor({
    platform: 'win32',
    exec: async (file, args) => {
      if (args.at(-1).includes('-Filter')) throw new Error('powershell is not here');
      return WINDOWS_TABLE;
    },
  });
  const empty = await failing.measure([{ id: 'a', pid: 900 }]);
  assert.equal(empty[0].processes[0].command, null);
});

test('ps that exits with an error still gives the lines it printed', async () => {
  const monitor = createProcessMonitor({
    platform: 'linux',
    exec: async (file, args) => {
      if (args.includes('pid=,args=')) throw Object.assign(new Error('exit 1'), { stdout: '  101 /bin/claude --ide\n' });
      return '    1     0   1000   0.0 Ss   /sbin/init\n  101     1  20000   1.5 Ss   /bin/claude\n';
    },
  });
  const [owner] = await monitor.measure([{ pid: 101 }]);
  assert.equal(owner.processes[0].command, '/bin/claude --ide');
  const none = createProcessMonitor({
    platform: 'linux',
    exec: async (file, args) => {
      if (args.includes('pid=,args=')) throw new Error('no output at all');
      return '    1     0   1000   0.0 Ss   /sbin/init\n  101     1  20000   1.5 Ss   /bin/claude\n';
    },
  });
  assert.equal((await none.measure([{ pid: 101 }]))[0].processes[0].command, null);
});

test("a Mac's disks: the startup disk is named by the link in /Volumes, and the others by their mount point", async (t) => {
  const df = ['Filesystem     1024-blocks      Used Available Capacity  Mounted on', '/dev/disk3s1s1   482797652  12348196  17515580    42%    /', '/dev/disk8s1    1953514552 953514552 1000000000    49%    /Volumes/Backup Disk'].join('\n');
  const mount = ['/dev/disk3s1s1 on / (apfs, sealed, local, read-only, journaled)', '/dev/disk8s1 on /Volumes/Backup Disk (apfs, local, nodev, nosuid, journaled, noowners)'].join('\n');
  t.mock.method(fs.promises, 'readdir', async () => ['Startup', 'Backup Disk']);
  t.mock.method(fs.promises, 'readlink', async (file) => {
    if (file === '/Volumes/Startup') return '/';
    throw new Error('not a link');
  });
  const monitor = createProcessMonitor({ platform: 'darwin', exec: async (file) => (file === 'df' ? df : mount) });
  assert.deepEqual(
    (await monitor.disks()).map((disk) => [disk.name, disk.primary]),
    [
      ['Startup', true],
      ['Backup Disk', false],
    ],
  );
});

test('a process that cannot be signalled is an error, and one that was killed already does not stop the others', async () => {
  const table = '  100     1  20000   1.5 Ss   /bin/zsh\n  101   100  30000   0.0 S    /bin/claude\n';
  const monitor = createProcessMonitor({
    platform: 'linux',
    exec: async () => table,
    kill: () => {
      throw new Error('EPERM: operation not permitted');
    },
  });
  assert.deepEqual(await monitor.killInTree(100, 101), { ok: false, error: 'EPERM: operation not permitted' });
  assert.deepEqual(await monitor.killTree(100), { ok: true, killed: 0 });
  assert.deepEqual(await monitor.killTree(555), { ok: false, error: 'The process has already ended' });
});

test('an environment that cannot be read is undefined, not an error', async () => {
  const monitor = createProcessMonitor({
    platform: 'linux',
    exec: async () => {
      throw new Error('ps is not here');
    },
  });
  assert.equal(await monitor.claudeConfigDir(100), undefined);
  assert.equal(parseEnvironmentValue('', '', 'CLAUDE_CONFIG_DIR'), null);
  assert.equal(parseEnvironmentValue('claude --ide HOME=/h CLAUDE_CONFIG_DIR=/a b TERM=x', 'claude --ide', 'CLAUDE_CONFIG_DIR'), '/a b');
});
