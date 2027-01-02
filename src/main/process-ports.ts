// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The ports the programs of this computer listen on, as each system tells them: lsof on a Mac, ss on Linux, netstat on Windows.

import type { Exec } from './process-monitor-context';
import { textOf } from './process-monitor-parsers';

export interface OpenPort {
  pid: number;
  port: number;
}

/** An address that answers on this computer's own name. */
const LOCAL = /^(?:\*|0\.0\.0\.0|127\.0\.0\.1|\[::1?\]):(\d+)$/;

function openPort(pid: string | undefined, address: string | undefined): OpenPort | null {
  const port = LOCAL.exec(address ?? '')?.[1];
  return pid && port ? { pid: Number(pid), port: Number(port) } : null;
}

const found = (ports: readonly (OpenPort | null)[]): OpenPort[] => ports.filter((port) => port !== null);

/** `lsof -F pn`: a line for the process, then one for each address. */
export function parseLsof(stdout: unknown): OpenPort[] {
  let pid = '';
  return found(
    textOf(stdout)
      .split('\n')
      .map((line) => {
        if (line.startsWith('p')) pid = line.slice(1);
        return line.startsWith('n') ? openPort(pid, line.slice(1)) : null;
      }),
  );
}

/** `ss -Hltnp`: the address is the fourth column, and the programs are at the end. */
export function parseSs(stdout: unknown): OpenPort[] {
  const lines = textOf(stdout).split('\n');
  return found(lines.flatMap((line) => [...line.matchAll(/\bpid=(\d+)/g)].map(([, pid]) => openPort(pid, line.trim().split(/\s+/)[3]))));
}

/** `netstat -ano`: who listens has no address at the other end. The name of the state is in the language of Windows. */
export function parseNetstat(stdout: unknown): OpenPort[] {
  const rows = textOf(stdout)
    .split(/\r?\n/)
    .map((line) => line.trim().split(/\s+/));
  return found(rows.map((row) => (row[0] === 'TCP' && /^(?:0\.0\.0\.0|\[::\]):0$/.test(row[2] ?? '') ? openPort(row.at(-1), row[1]) : null)));
}

const READERS: Readonly<Record<string, readonly [string, string[], (stdout: unknown) => OpenPort[]]>> = {
  win32: ['netstat.exe', ['-ano', '-p', 'TCP'], parseNetstat],
  linux: ['ss', ['-Hltnp'], parseSs],
  darwin: ['lsof', ['-nP', '-iTCP', '-sTCP:LISTEN', '-Fpn'], parseLsof],
};

/** The open ports; none on a computer that cannot tell. */
export async function openPorts(platform: string, exec: Exec): Promise<OpenPort[]> {
  const reader = READERS[platform];
  if (!reader) return [];
  const [program, args, parse] = reader;
  try {
    return parse(await exec(program, args));
  } catch {
    return [];
  }
}
