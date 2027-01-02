// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Access from the phone: its status and devices, read again every few seconds as nothing tells a view of them, and what
// is done with them.
import type { RemoteDevice, RemoteStatus } from '../../../../src/common/ipc/p3-answers';
import { useEffect, useState } from 'react';
import { useLoaded, useShell } from '../../ui/hooks';
import { attempt, useEvery } from '../attempt';
import { devicesOf, pairingOf, portOf, refusal, statusOf, type Pairing } from './remote-model';

const READ_MS = 2000;

export function useAccess() {
  const status = useLoaded('remote-status', async (link) => statusOf(await link.computer('remote-access-status')));
  const devices = useLoaded('remote-devices', async (link) => devicesOf(await link.computer('remote-access-list-devices')));
  const reload = (): void => {
    status.reload();
    devices.reload();
  };
  useEvery(READ_MS, reload);
  return { status, devices, reload };
}

type Access = ReturnType<typeof useAccess>;

/** The code being paired with: it goes once a new device has used it, and when it is cancelled. */
function usePairing(access: Access) {
  const { link, dialogs } = useShell();
  const [pairing, setPairing] = useState<Pairing | null>(null);
  const paired = pairing && access.devices.data?.find(({ id }) => !pairing.knownIds.has(id));
  // After the draw: the notice changes another component, which React refuses while this one is drawn.
  useEffect(() => {
    if (!paired) return;
    setPairing(null);
    dialogs.notice(`${paired.name} is paired`);
  }, [paired, dialogs]);
  const start = async (): Promise<void> => {
    await attempt(dialogs, async () => {
      const known = new Set((access.devices.data ?? []).map(({ id }) => id));
      const answer = await link.computer('remote-access-start-pairing', true);
      const made = pairingOf(answer, known);
      if (made) setPairing(made);
      else dialogs.notice(refusal(answer) ?? 'The computer gave no pairing link', 'error');
    });
  };
  // A code past its time pairs nobody: it is taken off the screen and said, as on the desktop.
  const ends = pairing?.expiresAt;
  useEffect(() => {
    if (ends === undefined) return undefined;
    const timer = setTimeout(() => {
      setPairing(null);
      dialogs.notice('The pairing code expired.');
    }, ends - Date.now());
    // It never keeps the program running by itself.
    timer.unref();
    return () => clearTimeout(timer);
  }, [ends, dialogs]);
  const open = pairing !== null;
  // The code stops being valid when it is no longer shown, however the view is left, as the desktop's dialog does.
  useEffect(() => {
    if (!open) return undefined;
    return () => void attempt(dialogs, () => Promise.resolve(link.computer('remote-access-cancel-pairing')));
  }, [open, link, dialogs]);
  return { pairing, start, cancel: (): void => setPairing(null) };
}

export function usePhoneAccess() {
  const { link, dialogs } = useShell();
  const access = useAccess();
  const code = usePairing(access);
  const act = async (ask: () => unknown): Promise<void> => {
    await attempt(dialogs, () => Promise.resolve(ask()));
    access.reload();
  };
  return {
    ...access,
    ...code,
    toggle: (status: RemoteStatus) => act(() => link.computer('remote-access-set-enabled', !status.enabled)),
    setPort: async (status: RemoteStatus): Promise<void> => {
      const typed = await dialogs.prompt({ title: 'Port', label: 'A port from 1024 to 65535', verb: 'set', initial: String(status.port ?? '') });
      if (typed === null) return;
      const port = portOf(typed);
      if (typeof port === 'string') dialogs.notice(port, 'error');
      else await act(() => link.computer('remote-access-set-port', port));
    },
    revoke: async (device: RemoteDevice): Promise<void> => {
      if (await dialogs.confirm({ title: `Remove ${device.name}?`, text: 'It can no longer reach this computer until it is paired again.', yes: 'Remove', danger: true })) await act(() => link.computer('remote-access-revoke-device', device.id));
    },
  };
}
