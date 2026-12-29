// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Phone access": the switch, pairing, the paired devices and the port.
import type { RemoteDevice, RemoteStatus } from '../../../../src/common/ipc/p3-answers';
import { useState, type ReactNode } from 'react';
import type { KeyBinding, ViewProps } from '../../ui/contract';
import { useKeys, useShell } from '../../ui/hooks';
import { List, Message, State, type ListRow } from '../../ui/kit';
import { useNow } from '../attempt';
import { PairingCode } from './pairing-code';
import { connectedIds, describeAccess, deviceDetail } from './remote-model';
import { usePhoneAccess } from './use-phone-access';

type Phone = ReturnType<typeof usePhoneAccess>;

function keysOf(phone: Phone, device: RemoteDevice | undefined, navigate: (view: string) => void): KeyBinding[] {
  const status = phone.status.data;
  if (phone.pairing) return [{ key: 'escape', label: 'cancel code', run: () => void phone.cancel() }];
  const keys: KeyBinding[] = [
    { key: 'i', label: 'internet', run: () => navigate('access.tunnels') },
    { key: 'o', label: 'outside apps', run: () => navigate('access.apps') },
  ];
  if (!status) return keys;
  keys.push({ key: 't', label: status.enabled ? 'turn off' : 'turn on', run: () => void phone.toggle(status) });
  keys.push({ key: 'p', label: 'port', run: () => void phone.setPort(status) });
  if (status.enabled) keys.push({ key: 'a', label: 'add a device', run: () => void phone.start() });
  if (device) keys.push({ key: 'x', label: 'remove', run: () => void phone.revoke(device) });
  return keys;
}

function Devices({ phone, status, focused, onSelect }: { phone: Phone; status: RemoteStatus; focused: boolean; onSelect: (device: RemoteDevice) => void }): ReactNode {
  const now = useNow();
  const connected = connectedIds(status);
  const row = (device: RemoteDevice): ListRow => ({ title: device.name, detail: deviceDetail(device, connected.has(device.id), now), mark: connected.has(device.id) ? '●' : '○', tone: connected.has(device.id) ? 'ok' : 'muted' });
  return <State of={phone.devices}>{(devices) => <List items={devices} keyOf={(device) => device.id} row={row} focused={focused} onSelect={onSelect} empty="No devices paired yet." />}</State>;
}

export function PhoneView({ focused }: ViewProps): ReactNode {
  const { navigation } = useShell();
  const phone = usePhoneAccess();
  const [selected, setSelected] = useState<string | null>(null);
  const device = phone.devices.data?.find(({ id }) => id === selected) ?? phone.devices.data?.[0];
  useKeys(
    focused,
    keysOf(phone, device, (view) => navigation.open(view, {})),
  );
  return (
    <State of={phone.status}>
      {(status) => (
        <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
          <Message text={describeAccess(status)} tone={status.enabled && status.running ? 'ok' : status.error ? 'danger' : 'muted'} />
          <Message text="While it is on, a paired phone or tablet on the same network (or the same Tailscale network, or from the Internet) can see and drive Axiboard. Everything it sends is encrypted end to end." />
          {phone.pairing ? <PairingCode pairing={phone.pairing} focused={focused} /> : <Devices phone={phone} status={status} focused={focused} onSelect={(one) => setSelected(one.id)} />}
        </box>
      )}
    </State>
  );
}
