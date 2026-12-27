// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where Ollama is: on this computer, or nowhere. The name in the address is
// resolved first, and the connection then goes to the number that was found, so
// that a name cannot answer one thing to the check and another to the request.
import type { LookupAddress } from 'node:dns';
import net from 'node:net';
import { problem } from './problem';

const PORT = 11434;
/** Said to a server to listen everywhere; a client reaches it here. */
const EVERYWHERE = new Set(['0.0.0.0', '[::]']);

export interface Endpoint {
  host: string;
  port: number;
}
export type Lookup = (hostname: string) => Promise<LookupAddress[]>;

const loopback = new net.BlockList();
loopback.addSubnet('127.0.0.0', 8, 'ipv4');
loopback.addAddress('::1', 'ipv6');

const isLoopback = ({ address, family }: LookupAddress): boolean => loopback.check(address, family === 6 ? 'ipv6' : 'ipv4');

/** As an address of the web: a host alone, or a port alone, has no scheme. */
function addressOf(given: string): string {
  if (given.includes('://')) return given;
  const host = given === '' || given.startsWith(':') ? `127.0.0.1${given}` : given;
  return `http://${host}`;
}

/** As OLLAMA_HOST is written: a host, a port, both, or an address. Null when it is none. */
function partsOf(given: string): Endpoint | null {
  const url = URL.parse(addressOf(given));
  if (url?.protocol !== 'http:' || url.username || url.password) return null;
  const host = EVERYWHERE.has(url.hostname) ? '127.0.0.1' : url.hostname.replace('[', '').replace(']', '');
  // An address with its scheme and no port is at the port of the web, for Ollama too.
  const usual = given.includes('://') ? 80 : PORT;
  return { host, port: Number(url.port) || usual };
}

/** The number to connect to, which is this computer's: any other ends in a problem. */
export async function endpointOf(given: string | undefined, lookup: Lookup): Promise<Endpoint> {
  const parts = partsOf(given?.trim() ?? '') ?? problem('elsewhere', 'The address of Ollama cannot be read');
  const found = await lookup(parts.host).catch((err: unknown) => problem('offline', 'The address of Ollama has no computer', err));
  // Ollama listens on the older of the two by itself, and "localhost" may be both.
  const first = found.find(({ family }) => family === 4) ?? found.at(0);
  if (!first || !found.every(isLoopback)) return problem('elsewhere', 'The address of Ollama is not this computer');
  return { host: first.address, port: parts.port };
}
