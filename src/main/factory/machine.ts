// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the factory reads of the computer before it starts another stage beside a running one: the load of the last minute,
// the cores, and the memory a program could still take. The load is the one the system gives (Windows gives none: 0, so
// there only the memory holds a stage back). The memory is the hard part: `os.freemem()` is the free pages of the kernel,
// which on a Mac is a few hundred MB on a computer with 10 GB to spare, because macOS keeps the memory it could give back
// (the inactive and speculative pages: caches) in use. On macOS the figure is `vm_stat`'s free, inactive and speculative
// pages; on Linux and Windows `os.freemem()` is already what is available (MemAvailable on Linux).
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import type { MachineReading } from './engine-types';

/** What the reader needs of the system; main hands over the real ones, the tests their own. */
interface MachineIo {
  platform: string;
  loadavg(): number[];
  cpus(): unknown[];
  freemem(): number;
  /** The output of `vm_stat` (macOS only; it may throw). */
  vmStat(): string;
}

const MB = 1024 * 1024;
/** Where macOS keeps it (a fixed place, never a lookup in the PATH). */
const VM_STAT = '/usr/bin/vm_stat';
const COUNTED_PAGES = new Set(['free', 'inactive', 'speculative']);

/** The free memory in MB that `vm_stat` reports, or null when its output is not the one expected. */
function freeMbOf(output: string): number | null {
  const size = /page size of (\d+) bytes/.exec(output);
  if (size === null) return null;
  const counted = new Map<string, number>();
  for (const [, name = '', count = ''] of output.matchAll(/^Pages (\w+):\s+(\d+)\./gm)) {
    if (COUNTED_PAGES.has(name)) counted.set(name, Number(count));
  }
  if (counted.size < COUNTED_PAGES.size) return null;
  const pages = [...counted.values()].reduce((sum, count) => sum + count, 0);
  return (pages * Number(size[1])) / MB;
}

/** The free memory in MB: `vm_stat`'s count on macOS, else (or when it cannot be read) `os.freemem()`. */
function freeMb(io: MachineIo): number {
  if (io.platform === 'darwin') {
    try {
      const counted = freeMbOf(io.vmStat());
      if (counted !== null) return counted;
    } catch {
      // vm_stat could not run: the kernel's own figure is a low one, never a high one, so the factory only errs on the safe side.
    }
  }
  return io.freemem() / MB;
}

/** A reader of the machine: its load of the last minute, its cores, and the memory it could give. */
function createMachineReader(io: MachineIo): () => MachineReading {
  return () => ({ load: io.loadavg()[0] ?? 0, cpus: io.cpus().length, freeMb: Math.round(freeMb(io)) });
}

/** The computer this process runs on. */
const SYSTEM_IO: MachineIo = {
  platform: process.platform,
  loadavg: () => os.loadavg(),
  cpus: () => os.cpus(),
  freemem: () => os.freemem(),
  vmStat: () => execFileSync(VM_STAT, { encoding: 'utf8', timeout: 2000 }),
};

/** The reader of this computer. */
const systemMachine = createMachineReader(SYSTEM_IO);

export type { MachineIo };
export { createMachineReader, freeMbOf, SYSTEM_IO, systemMachine };
