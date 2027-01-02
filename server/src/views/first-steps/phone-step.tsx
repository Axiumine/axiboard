// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The third step: Axiboard Mobile. The access is off until the user turns it on; turned on with no device yet, a code to
// scan is there at once. The rest stays in Phone access (views/access).
import type { RemoteDevice, RemoteStatus } from '../../../../src/common/ipc/p3-answers';
import type { ReactNode } from 'react';
import type { KeyBinding, ViewProps } from '../../ui/contract';
import { useCopy } from '../../ui/clipboard';
import { useKeys, useShell } from '../../ui/hooks';
import { Message, State } from '../../ui/kit';
import type { Link } from '../../link/link';
import { PairingCode } from '../access/pairing-code';
import { connectedIds, describeAccess, devicesOf, statusOf } from '../access/remote-model';
import type { usePhoneAccess } from '../access/use-phone-access';
import { attempt } from '../attempt';
import { StepPage } from './step-page';

type Phone = ReturnType<typeof usePhoneAccess>;

/** Turned on with no device yet. */
async function isNewAccess(link: Link): Promise<boolean> {
  if (!statusOf(await link.computer('remote-access-status')).running) return false;
  return devicesOf(await link.computer('remote-access-list-devices')).length === 0;
}

function Devices({ devices, status }: Readonly<{ devices: readonly RemoteDevice[]; status: RemoteStatus }>): ReactNode {
  const connected = connectedIds(status);
  return devices.map(({ id, name }) => <Message key={id} text={`✓ ${name}${connected.has(id) ? ' · connected' : ''}`} tone="ok" />);
}

const ABOUT = 'A paired phone or tablet on the same network can see and drive Axiboard. What it sends is encrypted end to end.';

function useTurn(phone: Phone): (status: RemoteStatus) => Promise<void> {
  const { link, dialogs } = useShell();
  return async (status) => {
    await phone.toggle(status);
    if (status.enabled) return;
    await attempt(dialogs, async () => {
      if (await isNewAccess(link)) await phone.start();
    });
  };
}

interface Acts {
  readonly turn: (status: RemoteStatus) => Promise<void>;
  readonly copy: (text: string) => void;
  readonly devices: readonly RemoteDevice[];
}

function keysOf(phone: Phone, { turn, copy, devices }: Acts): KeyBinding[] {
  const { pairing } = phone;
  const status = phone.status.data;
  if (pairing) {
    return [
      { key: 'escape', label: 'cancel code', run: () => phone.cancel() },
      { key: 'c', label: 'copy link', run: () => copy(pairing.link) },
    ];
  }
  if (!status) return [];
  const keys: KeyBinding[] = [{ key: 't', label: status.enabled ? 'turn off' : 'turn on', lead: true, run: () => void turn(status) }];
  if (status.running) keys.push({ key: 'a', label: devices.length ? 'add a device' : 'show a code', run: () => void phone.start() });
  return keys;
}

export function PhoneStep({ phone, focused }: Readonly<{ phone: Phone; focused: ViewProps['focused'] }>): ReactNode {
  const turn = useTurn(phone);
  const copy = useCopy();
  const devices = phone.devices.data ?? [];
  useKeys(focused, keysOf(phone, { turn, copy, devices }));
  if (phone.pairing) return <PairingCode pairing={phone.pairing} focused={focused} />;
  return (
    <StepPage title="Axiboard on your phone" text="Read the sessions, answer their questions and start new ones away from this computer.">
      <State of={phone.status}>
        {(status) => (
          <box flexDirection="column" flexShrink={0}>
            <Message text={`Mobile app access: ${describeAccess(status)}`} tone="text" />
            <Message text={ABOUT} />
            <Devices devices={devices} status={status} />
          </box>
        )}
      </State>
    </StepPage>
  );
}
