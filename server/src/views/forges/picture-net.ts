// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Asking for a picture that a text others wrote names. Such a text must not make this computer ask what only it, or its
// network, can reach: every address of a name is looked at, the connection goes to those and to no other, and each
// redirect is looked at the same way. One host may be in a private network: the one of the project's own GitLab.
import dns, { type LookupAddress } from 'node:dns';
import http, { type IncomingMessage } from 'node:http';
import https from 'node:https';
import { BlockList, isIP, type LookupFunction } from 'node:net';

const NOT_LOADED = 'The picture was not loaded:';

/** The IPv4 networks of this computer, of private networks and of no host: the first address, then the bits. */
const PRIVATE_V4: readonly (readonly [number, number, number, number, number])[] = [
  [0, 0, 0, 0, 8],
  [10, 0, 0, 0, 8],
  [100, 64, 0, 0, 10],
  [127, 0, 0, 0, 8],
  [169, 254, 0, 0, 16],
  [172, 16, 0, 0, 12],
  [192, 0, 0, 0, 24],
  [192, 0, 2, 0, 24],
  [192, 88, 99, 0, 24],
  [192, 168, 0, 0, 16],
  [198, 18, 0, 0, 15],
  [198, 51, 100, 0, 24],
  [203, 0, 113, 0, 24],
  [224, 0, 0, 0, 4],
  [240, 0, 0, 0, 4],
];

/** The IPv6 ones, by their first groups: ::/96 (with ::1), a site's NAT64, discard, Teredo, documentation, 6to4, unique local, link and site local, multicast. */
const PRIVATE_V6: readonly (readonly [readonly number[], number])[] = [
  [[], 96],
  [[0x64, 0xff9b, 1], 48],
  [[0x100], 64],
  [[0x2001, 0], 32],
  [[0x2001, 0xdb8], 32],
  [[0x2002], 16],
  [[0xfc00], 7],
  [[0xfe80], 10],
  [[0xfec0], 10],
  [[0xff00], 8],
];

const refused = new BlockList();
for (const [a, b, c, d, bits] of PRIVATE_V4) {
  const network = [a, b, c, d].join('.');
  // An IPv4 rule holds for the address mapped in IPv6 too; NAT64 carries it in another.
  refused.addSubnet(network, bits, 'ipv4');
  refused.addSubnet(`64:ff9b::${network}`, 96 + bits, 'ipv6');
}
for (const [groups, bits] of PRIVATE_V6) {
  const first = groups.map((group) => group.toString(16)).join(':');
  refused.addSubnet(`${first}::`, bits, 'ipv6');
}

const isPrivate = ({ address, family }: LookupAddress): boolean => refused.check(address, family === 6 ? 'ipv6' : 'ipv4');

interface Target {
  readonly url: URL;
  /** The project's own GitLab: it may be in a private network, on any port. */
  readonly isOwn: boolean;
}

/** `address`, from `base` when it is a redirect's, as it may be asked; or it throws why not. `own` is a host with its port. */
function targetOf(address: string, base: URL | undefined, own: string | undefined): Target {
  if (!URL.canParse(address, base)) throw new Error(`${NOT_LOADED} its address cannot be read.`);
  const url = new URL(address, base);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error(`${NOT_LOADED} only http and https addresses are read.`);
  // No login goes with it.
  url.username = '';
  url.password = '';
  const isOwn = url.host === own?.toLowerCase();
  if (!isOwn && url.port !== '') throw new Error(`${NOT_LOADED} its address is on an unusual port.`);
  return { url, isOwn };
}

/** The addresses the connection may go to: those of the name, each looked at, or the host itself when it is one. */
async function addressesOf({ url, isOwn }: Target): Promise<LookupAddress[]> {
  const host = url.hostname.startsWith('[') ? url.hostname.slice(1, -1) : url.hostname;
  const family = isIP(host);
  const addresses = family
    ? [{ address: host, family }]
    : await dns.promises.lookup(host, { all: true }).catch((error: unknown) => {
        throw new Error(`${NOT_LOADED} no address was found for ${host}.`, { cause: error });
      });
  if (!isOwn && addresses.some(isPrivate)) throw new Error(`${NOT_LOADED} its address is on this computer or a private network.`);
  return addresses;
}

const HEADERS = { accept: 'image/*', 'accept-encoding': 'identity', 'user-agent': 'Axiboard' };

function send({ url }: Target, addresses: LookupAddress[], signal: AbortSignal): Promise<IncomingMessage> {
  // No second question to a name server, which could answer another address: the connection is given those looked at.
  const lookup: LookupFunction = (_name, _options, answer) => {
    // Later, as a name server answers.
    process.nextTick(answer, null, addresses);
  };
  // autoSelectFamily: the lookup is always asked for all of them. No agent: no connection of another request is reused.
  const options = { lookup, autoSelectFamily: true, agent: false, signal, headers: HEADERS };
  return new Promise((resolve, reject) => {
    const sent = url.protocol === 'https:' ? https.request(url, options, resolve) : http.request(url, options, resolve);
    // Of several addresses that fail, the error has no words of its own.
    sent.on('error', (error) => reject(new Error(`${NOT_LOADED} its server could not be reached.`, { cause: error })));
    // An answer that asks for another protocol ends the connection with no response and no error: nothing else would end
    // the wait, not even its time. After a response or an error this says nothing.
    sent.on('close', () => reject(new Error(`${NOT_LOADED} its server gave no answer to it.`))).end();
  });
}

const REDIRECTS = new Set([301, 302, 303, 307, 308]);
const MOST_REDIRECTS = 3;

/** The answer for a picture, after its redirects. `own` is the host of the project's own GitLab, if it has one. */
export async function askPicture(address: string, own: string | undefined, signal: AbortSignal): Promise<IncomingMessage> {
  let target = targetOf(address, undefined, own);
  for (let hop = 0; hop <= MOST_REDIRECTS; hop += 1) {
    const response = await send(target, await addressesOf(target), signal);
    const { location } = response.headers;
    if (location === undefined || !REDIRECTS.has(Number(response.statusCode))) return response;
    response.destroy();
    target = targetOf(location, target.url, own);
  }
  throw new Error(`${NOT_LOADED} its address sends on too many times.`);
}
