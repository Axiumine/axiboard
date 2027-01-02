// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The ports the programs of this computer listen on (process-ports.ts), as lsof, ss and netstat tell them.
const test = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');

const { openPorts, parseLsof, parseNetstat, parseSs } = require(paths.file('src/main/process-ports.ts'));

const LSOF = 'p41\nf11\nn*:5173\nf13\nn[::1]:5173\np42\nf6\nn127.0.0.1:3000\nf7\nn192.168.1.5:8080\nn\n';
const SS = `LISTEN 0      511          0.0.0.0:3000      0.0.0.0:*    users:(("node",pid=42,fd=20))
LISTEN 0      511             [::]:3000         [::]:*    users:(("node",pid=42,fd=21),("node",pid=43,fd=21))
LISTEN 0      128          127.0.0.1:631       0.0.0.0:*
cut pid=7
`;
const NETSTAT = `
Connessioni attive

  Proto  Indirizzo locale       Indirizzo esterno      Stato           PID
  TCP    0.0.0.0:5173           0.0.0.0:0              IN ASCOLTO      42\r
  TCP    127.0.0.1:50000        127.0.0.1:5173         STABILITA       43\r
  TCP    [::1]:3000             [::]:0                 LISTENING       44\r
  TCP
`;

test('each system says who listens, and only what answers on this computer’s own name is kept', () => {
  assert.deepEqual(parseLsof(LSOF), [
    { pid: 41, port: 5173 },
    { pid: 41, port: 5173 },
    { pid: 42, port: 3000 },
  ]);
  assert.deepEqual(parseSs(SS), [
    { pid: 42, port: 3000 },
    { pid: 42, port: 3000 },
    { pid: 43, port: 3000 },
  ]);
  assert.deepEqual(parseNetstat(NETSTAT), [
    { pid: 42, port: 5173 },
    { pid: 44, port: 3000 },
  ]);
});

test('the program of the system is asked; one that is not there, or another system, tells none', async () => {
  const asked = [];
  const exec = async (program) => {
    asked.push(program);
    return { lsof: LSOF, ss: SS, 'netstat.exe': NETSTAT }[program];
  };
  for (const [platform, count] of [
    ['darwin', 3],
    ['linux', 3],
    ['win32', 2],
    ['plan9', 0],
  ])
    assert.equal((await openPorts(platform, exec)).length, count, platform);
  assert.deepEqual(asked, ['lsof', 'ss', 'netstat.exe']);
  assert.deepEqual(await openPorts('linux', () => Promise.reject(new Error('ENOENT'))), []);
});
