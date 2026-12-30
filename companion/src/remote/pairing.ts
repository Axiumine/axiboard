// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { InternetRoutes } from '@/remote/client';
import { decodeUtf8, fromBase64, KEY_BYTES, PROTOCOL_VERSION } from '@axiboard/shared/remote-protocol';

/** What the pairing QR code on the desktop carries. */
export type PairingPayload = {
  version: number;
  desktopName: string;
  addresses: string[];
  port: number;
  desktopKey: Uint8Array;
  code: Uint8Array;
  expiresAt: number;
  /** The computer's access key, for every connection; none from a computer before it. */
  accessKey?: string;
  /** Its ways in from the Internet. */
  routes: InternetRoutes;
};

const ACCESS_KEY_RE = /^[A-Za-z0-9_-]{16,64}$/;
const ROUTE_RE = /^wss:\/\/[a-z0-9.-]+(?::\d{1,5})?$/i;

/** The Internet routes a link names, keeping only wss:// addresses of the ways the app knows. */
function readRoutes(raw: unknown): InternetRoutes {
  const routes: InternetRoutes = {};
  if (!raw || typeof raw !== 'object') return routes;
  for (const name of ['cloudflare', 'ngrok'] as const) {
    const value = (raw as Record<string, unknown>)[name];
    if (typeof value === 'string' && ROUTE_RE.test(value)) routes[name] = value;
  }
  return routes;
}

export class PairingLinkError extends Error {}

function fromBase64Url(text: string): Uint8Array {
  const base64 = text.replace(/-/g, '+').replace(/_/g, '/');
  return fromBase64(base64 + '='.repeat((4 - (base64.length % 4)) % 4));
}

/** What the d= of a link holds; a PairingLinkError when it is no pairing link, or cannot be read. */
function linkData(link: string): any {
  const match = /^axiboard:\/\/pair\?(?:.*&)?d=([A-Za-z0-9_-]+)/.exec(link.trim());
  if (!match) throw new PairingLinkError('This is not an Axiboard pairing code.');
  try {
    return JSON.parse(decodeUtf8(fromBase64Url(match[1])));
  } catch {
    throw new PairingLinkError('The pairing code could not be read. Show a new one on the computer.');
  }
}

function isWhole(link: string): boolean {
  try {
    linkData(link);
    return true;
  } catch {
    return false;
  }
}

/** What a link selected by hand in a terminal has between its rows: spaces, line breaks, borders and a scroll bar (box and block characters). */
const BETWEEN_ROWS = /[\s\u2500-\u259f]+/;

/**
 * The pairing link in what was pasted: a message can carry words around it, and quotes, and a link selected
 * in a terminal comes in several rows, so its pieces are put together until the code can be read.
 * The text itself when there is no link.
 */
export function pastedLink(text: string): string {
  const match = /axiboard:\/\/pair\/?\?([\s\S]*)/.exec(text);
  if (!match) return text;
  let link = 'axiboard://pair?';
  for (const piece of match[1].split(BETWEEN_ROWS)) {
    link += piece;
    if (isWhole(link)) break;
  }
  return link;
}

/**
 * Read a pairing link: axiboard://pair?d=<base64url JSON>. Throws a
 * PairingLinkError with a message the user can act on.
 */
export function parsePairingLink(link: string, now = Date.now()): PairingPayload {
  const raw = linkData(link);
  if (raw?.v !== PROTOCOL_VERSION) {
    throw new PairingLinkError(raw?.v > PROTOCOL_VERSION ? 'Axiboard on the computer is newer than this app. Update the app.' : 'Axiboard on the computer is older than this app. Update Axiboard.');
  }
  const addresses = Array.isArray(raw.a) ? raw.a.filter((a: unknown) => typeof a === 'string' && a.length > 0) : [];
  let desktopKey: Uint8Array;
  let code: Uint8Array;
  try {
    desktopKey = fromBase64(raw.k);
    code = fromBase64(raw.c);
  } catch {
    throw new PairingLinkError('The pairing code is damaged. Show a new one on the computer.');
  }
  if (!addresses.length || !Number.isInteger(raw.p) || desktopKey.length !== KEY_BYTES || code.length !== KEY_BYTES) {
    throw new PairingLinkError('The pairing code is incomplete. Show a new one on the computer.');
  }
  if (typeof raw.x === 'number' && raw.x < now) {
    throw new PairingLinkError('This pairing code has expired. Show a new one on the computer.');
  }
  return {
    version: raw.v,
    desktopName: typeof raw.n === 'string' && raw.n ? raw.n : 'Computer',
    addresses,
    port: raw.p,
    desktopKey,
    code,
    expiresAt: raw.x,
    accessKey: typeof raw.ak === 'string' && ACCESS_KEY_RE.test(raw.ak) ? raw.ak : undefined,
    routes: readRoutes(raw.r),
  };
}
