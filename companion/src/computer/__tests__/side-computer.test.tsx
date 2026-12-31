// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { expect, it } from '@jest/globals';

import { clock, connectionWords } from '../connection-words';

const at = (address: string) => ({ state: 'online' as const, address, hello: {} as never });
const at912 = new Date(2026, 0, 5, 9, 12).getTime();

it('says by which network the computer is reached', () => {
  expect(connectionWords(at('100.101.2.3'), {}, null)).toBe('Connected on your tailnet');
  expect(connectionWords(at('studio.example.ts.net:47200'), { route: 'lan' }, null)).toBe('Connected on your tailnet');
  expect(connectionWords(at('192.168.1.20'), { route: 'lan' }, null)).toBe('Connected on your network');
  expect(connectionWords(at('100.200.0.1'), {}, null)).toBe('Connected on your network');
  expect(connectionWords(at('a.example'), { route: 'cloudflare' }, null)).toBe('Connected through Cloudflare');
  expect(connectionWords(at('a.example'), { route: 'ngrok' }, null)).toBe('Connected through ngrok');
});

it('says since when it does not answer, once it had', () => {
  expect(clock(at912)).toBe('09:12');
  expect(connectionWords({ state: 'connecting' }, {}, at912)).toBe('Not connected since 09:12');
  expect(connectionWords({ state: 'connecting' }, {}, null)).toBe('Connecting…');
  expect(connectionWords({ state: 'offline', retryInMs: 1000, error: 'x' }, {}, null)).toBe('Not connected');
});
