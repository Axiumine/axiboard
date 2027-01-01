// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A network that is made up, for the pictures of a text: the names have the addresses given, and each request of
// node:http and node:https is answered here.
import dns, { type LookupAddress } from 'node:dns';
import { EventEmitter } from 'node:events';
import http from 'node:http';
import https from 'node:https';
import { Readable } from 'node:stream';
import type { TestContext } from 'node:test';

export interface Answer {
  readonly status?: number;
  readonly type?: string;
  readonly location?: string;
  readonly body?: Buffer | string;
}

const PUBLIC: LookupAddress = { address: '93.184.215.14', family: 4 };

/**
 * Answers each request with `answer`, and gives the addresses that were asked, in their order. A name with no address
 * (null) is not found. Once in a test: node:test does not put back what was mocked twice.
 */
export function madeUpNetwork(t: TestContext, answer: (url: string) => Answer, addresses: (host: string) => readonly LookupAddress[] | null = () => [PUBLIC]): string[] {
  const asked: string[] = [];
  t.mock.method(dns.promises, 'lookup', (host: string) => {
    const found = addresses(host);
    return found ? Promise.resolve([...found]) : Promise.reject(new Error(`getaddrinfo ENOTFOUND ${host}`));
  });
  const request = (url: URL, _options: unknown, arrived: (response: Readable) => void): EventEmitter => {
    asked.push(url.href);
    const { status = 200, type = 'image/png', location, body = '' } = answer(url.href);
    const bytes = typeof body === 'string' ? Buffer.from(body) : body;
    const response = Object.assign(Readable.from([bytes]), { statusCode: status, headers: { 'content-type': type, location } });
    return Object.assign(new EventEmitter(), { end: () => process.nextTick(arrived, response) });
  };
  t.mock.method(http, 'request', request);
  t.mock.method(https, 'request', request);
  return asked;
}
