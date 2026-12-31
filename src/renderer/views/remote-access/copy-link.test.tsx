// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The pairing link in the Mobile app access dialog: copied for a computer that
// pairs by pasting it (Axiboard Remote). Not in the goldens: it came after them.
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { RemoteAccess } from './RemoteAccess';
import { must } from '../../../../testing/must';

const ON = { enabled: true, running: true, port: 47200, error: null, clients: [], paired: 0, tunnels: {} };
const LINK = 'axiboard://pair?d=ZGVtbw';

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
});

async function openPairing(pairing: object) {
  const api = {
    remoteAccessStatus: () => Promise.resolve(ON),
    onRemoteAccessStatus: () => {},
    listRemoteDevices: () => Promise.resolve([]),
    startRemotePairing: vi.fn<(asLink?: boolean) => Promise<object>>(() => Promise.resolve({ qrSvg: '<svg></svg>', expiresAt: Date.now() + 120_000, addresses: ['192.0.2.10'], port: 47200, ...pairing })),
    cancelRemotePairing: () => {},
    writeClipboard: vi.fn<(text: string) => Promise<void>>(() => Promise.resolve()),
  };
  Object.assign(window, { api: api });
  document.body.innerHTML = '<button id="remote-access-devices-btn"><span class="remote-access-count"></span></button>';
  render(<RemoteAccess />);
  await act(async () => {
    must(document.getElementById('remote-access-devices-btn')).click();
    await Promise.resolve();
  });
  await act(async () => {
    screen.getByText('Add a device').click();
    await Promise.resolve();
  });
  return api;
}

test('Copy link copies a link that lasts longer, and the next copies are of the same', async () => {
  const api = await openPairing({ link: 'axiboard://pair?d=b25zY3JlZW4' });
  api.startRemotePairing.mockResolvedValueOnce({ qrSvg: '<svg></svg>', expiresAt: Date.now() + 600_000, addresses: ['192.0.2.10'], port: 47200, link: LINK });
  await act(async () => {
    screen.getByText('Copy link').click();
    await Promise.resolve();
  });
  expect(api.startRemotePairing.mock.calls).toEqual([[], [true]]);
  expect(api.writeClipboard).toHaveBeenLastCalledWith(LINK);
  expect(screen.getByText(/^Link copied\./)).toBeTruthy();
  expect(must(document.querySelector('.remote-pair-expiry')).textContent).toMatch(/^(10:00|9:59)$/);
  await act(async () => {
    screen.getByText('Copy again').click();
    await Promise.resolve();
  });
  expect(api.startRemotePairing).toHaveBeenCalledTimes(2);
  expect(api.writeClipboard.mock.calls).toEqual([[LINK], [LINK]]);
});

test('a link that cannot be made says why', async () => {
  const api = await openPairing({ link: LINK });
  api.startRemotePairing.mockResolvedValueOnce({ error: 'Turn remote access on first' });
  await act(async () => {
    screen.getByText('Copy link').click();
    await Promise.resolve();
  });
  expect(api.writeClipboard).not.toHaveBeenCalled();
  expect(screen.getByText('Turn remote access on first')).toBeTruthy();
});

test('without a link there is nothing to copy', async () => {
  await openPairing({});
  expect(document.querySelector('.remote-qr')).not.toBeNull();
  expect(screen.queryByText('Copy link')).toBeNull();
});
