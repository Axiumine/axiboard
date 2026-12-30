// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { expect, test } from '@jest/globals';
import { encodeUtf8, toBase64 } from '@axiboard/shared/remote-protocol';

import { PairingLinkError, parsePairingLink, pastedLink } from '../pairing';

/** A link built the way remote-server.js pairingLink() builds it. */
function link(payload: object, scheme = 'axiboard') {
  const data = toBase64(encodeUtf8(JSON.stringify(payload)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
  return `${scheme}://pair?d=${data}`;
}

const key = toBase64(new Uint8Array(32).fill(251));
const code = toBase64(new Uint8Array(32).fill(7));
const valid = { v: 1, n: 'Studio Mac', a: ['192.168.1.20', 'studio-mac.local'], p: 47100, k: key, c: code, x: 2_000 };

test('a valid link gives the computer and the code', () => {
  const payload = parsePairingLink(link(valid), 1_000);
  expect(payload.desktopName).toBe('Studio Mac');
  expect(payload.addresses).toEqual(['192.168.1.20', 'studio-mac.local']);
  expect(payload.port).toBe(47100);
  expect([...payload.desktopKey]).toEqual(new Array(32).fill(251));
  expect([...payload.code]).toEqual(new Array(32).fill(7));
});

test('a link is found in the message it was sent with', () => {
  for (const text of [link(valid), ` ${link(valid)}\n`, `Here it is: "${link(valid)}" (ten minutes)`, `<${link(valid).replace('pair?', 'pair/?')}>`]) {
    expect(parsePairingLink(pastedLink(text), 1_000).desktopName).toBe('Studio Mac');
  }
  expect(pastedLink('https://example.com')).toBe('https://example.com');
});

test('a link selected by hand in the terminal of Axiboard Server comes in rows, with a scroll bar beside some', () => {
  const whole = link({ ...valid, ak: 'AbC_dEf-1234567890abcd' });
  const rows = whole.match(/.{1,40}/g)!;
  const selected = rows.map((row, at) => ` ${row}${at % 2 ? '     █' : ''}`).join('\n');
  const texts = [
    selected,
    // A field of one line drops the line breaks.
    selected.replace(/\n/g, ''),
    // The rows can break right after the question mark, between the borders of a panel.
    `│ axiboard://pair? │\r\n│ ${whole.slice('axiboard://pair?'.length)} ▀\n`,
    // What is under the link was selected with it.
    `${selected}\n This computer: 192.168.1.20, port 47100`,
  ];
  for (const text of texts) expect(pastedLink(text)).toBe(whole);
});

test('rows that do not make a whole link are refused', () => {
  const half = link(valid).slice(0, 60);
  expect(() => parsePairingLink(pastedLink(` ${half.slice(0, 30)}█\n ${half.slice(30)}█`), 1_000)).toThrow('could not be read');
  expect(() => parsePairingLink(pastedLink('axiboard://pair?'), 1_000)).toThrow('This is not an Axiboard pairing code.');
});

test('a link of any other scheme is refused', () => {
  expect(() => parsePairingLink(link(valid, 'axiboard-x'), 1_000)).toThrow('This is not an Axiboard pairing code.');
  expect(() => parsePairingLink(link(valid, 'other'), 1_000)).toThrow('This is not an Axiboard pairing code.');
});

test('a link read from the real desktop (base64url, no padding) parses', () => {
  // As produced by axiboard's pairingLink for this payload.
  const real = 'axiboard://pair?d=eyJ2IjoxLCJuIjoiTWFjIiwiYSI6WyIxOTIuMTY4LjEuMjAiXSwicCI6NDcxMDAsImsiOiIrL3Y3Ky92NysvdjcrL3Y3Ky92NysvdjcrL3Y3Ky92NysvdjcrL3Y3Ky9zPSIsImMiOiJCd2NIQndjSEJ3Y0hCd2NIQndjSEJ3Y0hCd2NIQndjSEJ3Y0hCd2NIQndjPSIsIngiOjEyM30';
  expect(parsePairingLink(real, 0).addresses).toEqual(['192.168.1.20']);
});

test('anything else is refused with a message the user can act on', () => {
  expect(() => parsePairingLink('https://example.com')).toThrow('This is not an Axiboard pairing code.');
  expect(() => parsePairingLink('axiboard://pair?d=@@@')).toThrow(PairingLinkError);
  expect(() => parsePairingLink(link({ ...valid, v: 2 }), 1_000)).toThrow('newer than this app');
  expect(() => parsePairingLink(link({ ...valid, a: [] }), 1_000)).toThrow('incomplete');
  expect(() => parsePairingLink(link({ ...valid, k: 'AAAA' }), 1_000)).toThrow('incomplete');
  expect(() => parsePairingLink(link(valid), 3_000)).toThrow('expired');
});

test('a link from a computer reachable from the Internet gives its access key and routes', () => {
  const payload = parsePairingLink(link({ ...valid, ak: 'AbC_dEf-1234567890abcd', r: { cloudflare: 'wss://ax.example.com', ngrok: 'wss://abc.ngrok-free.app' } }), 1_000);
  expect(payload.accessKey).toBe('AbC_dEf-1234567890abcd');
  expect(payload.routes).toEqual({ cloudflare: 'wss://ax.example.com', ngrok: 'wss://abc.ngrok-free.app' });
});

test('routes that are not wss addresses, unknown ones and a malformed key are left out', () => {
  const payload = parsePairingLink(link({ ...valid, ak: 'bad key!', r: { cloudflare: 'http://ax.example.com', ngrok: 'wss://ok.ngrok-free.app/path', other: 'wss://x.example.com' } }), 1_000);
  expect(payload.accessKey).toBeUndefined();
  expect(payload.routes).toEqual({});
});

test('a link from before the access key has neither', () => {
  const payload = parsePairingLink(link(valid), 1_000);
  expect(payload.accessKey).toBeUndefined();
  expect(payload.routes).toEqual({});
});
