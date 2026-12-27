// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the factory reads of the computer (src/main/factory/machine.ts): the load, the cores and the memory a program could
// take, which on macOS is not what os.freemem() says.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');

const { createMachineReader, freeMbOf, SYSTEM_IO, systemMachine } = require(paths.file('src/main/factory/machine'));

const MB = 1024 * 1024;
// A Mac with 16 KB pages: 20000 free, 600000 inactive and 2000 speculative pages are about 9.7 GB, while the kernel's own
// "free" is 312 MB.
const VM_STAT = [
  'Mach Virtual Memory Statistics: (page size of 16384 bytes)',
  'Pages free:                                    20000.',
  'Pages active:                                 619211.',
  'Pages inactive:                               600000.',
  'Pages speculative:                              2000.',
  'Pages wired down:                             213671.',
].join('\n');
const EXPECTED_MB = ((20000 + 600000 + 2000) * 16384) / MB;

function io(over = {}) {
  return { platform: 'darwin', loadavg: () => [2.5, 2, 1], cpus: () => new Array(8).fill({}), freemem: () => 312 * MB, vmStat: () => VM_STAT, ...over };
}

test('on a Mac the free memory is the free, inactive and speculative pages of vm_stat', () => {
  assert.deepEqual(createMachineReader(io())(), { load: 2.5, cpus: 8, freeMb: Math.round(EXPECTED_MB) });
  assert.ok(Math.round(EXPECTED_MB) > 9000);
});

test("on a Mac that vm_stat cannot be read on, or reads in a way that is not known, the kernel's own figure stands", () => {
  const kernel = { load: 2.5, cpus: 8, freeMb: 312 };
  assert.deepEqual(
    createMachineReader(
      io({
        vmStat: () => {
          throw new Error('ENOENT');
        },
      }),
    )(),
    kernel,
  );
  assert.deepEqual(createMachineReader(io({ vmStat: () => 'nothing useful' }))(), kernel);
  assert.deepEqual(createMachineReader(io({ vmStat: () => VM_STAT.replace('Pages speculative', 'Pages other') }))(), kernel);
});

test('elsewhere os.freemem() is the figure and vm_stat is not run', () => {
  const asked = [];
  for (const platform of ['linux', 'win32']) {
    const reader = createMachineReader(
      io({
        platform,
        vmStat: () => {
          asked.push(platform);
          return VM_STAT;
        },
      }),
    );
    assert.equal(reader().freeMb, 312);
  }
  assert.deepEqual(asked, []);
});

test('a system with no load average (Windows gives none) has a load of 0', () => {
  assert.equal(createMachineReader(io({ loadavg: () => [] }))().load, 0);
});

test('freeMbOf counts the three kinds of page by the size of a page', () => {
  assert.equal(freeMbOf('Mach Virtual Memory Statistics: (page size of 4096 bytes)\nPages free: 256.\nPages inactive: 256.\nPages speculative: 256.'), 3);
  assert.equal(freeMbOf('page size of 4096 bytes\nPages free: 1.'), null);
  assert.equal(freeMbOf('Pages free: 1.'), null);
});

test('the reader of this computer gives numbers the engine can use, and vm_stat is run where there is one', () => {
  const reading = systemMachine();
  assert.ok(reading.cpus > 0);
  assert.ok(reading.load >= 0);
  assert.ok(reading.freeMb > 0);
  if (process.platform === 'darwin') assert.match(SYSTEM_IO.vmStat(), /page size of \d+ bytes/);
  else assert.throws(() => SYSTEM_IO.vmStat());
});
