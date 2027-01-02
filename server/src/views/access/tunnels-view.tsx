// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "From the Internet": the Cloudflare and ngrok tunnels, set up or removed.
import type { RemoteStatus } from '../../../../src/common/ipc/p3-answers';
import { tunnelState } from '@axiboard/shared/remote-tunnel-state';
import { useState, type ReactNode } from 'react';
import type { Dialogs, KeyBinding, ViewProps } from '../../ui/contract';
import { useKeys, useShell } from '../../ui/hooks';
import { List, Message, State, type ListRow } from '../../ui/kit';
import { attempt } from '../attempt';
import { TUNNELS, type Tunnel, type TunnelField } from './remote-model';
import { useAccess } from './use-phone-access';

/** Asks each field in turn; null as soon as one is left. */
async function ask(dialogs: Dialogs, title: string, fields: readonly TunnelField[]): Promise<Record<string, string> | null> {
  const values: Record<string, string> = {};
  for (const field of fields) {
    const value = await dialogs.prompt({ title, label: field.hint ? `${field.label}. ${field.hint}` : field.label, verb: 'set', secret: field.secret === true });
    if (value === null) return null;
    values[field.key] = value.trim();
  }
  return values;
}

function useTunnels(reload: () => void) {
  const { link, dialogs } = useShell();
  const send = async (run: () => unknown): Promise<void> => {
    await attempt(dialogs, () => Promise.resolve(run()));
    reload();
  };
  return {
    setUp: async (tunnel: Tunnel): Promise<void> => {
      const values = await ask(dialogs, `Set up ${tunnel.label}`, tunnel.setup);
      if (values) await send(() => link.computer('remote-tunnel-setup', tunnel.id, values));
    },
    remove: async (tunnel: Tunnel): Promise<void> => {
      if (!(await dialogs.confirm({ title: `Remove ${tunnel.label}?`, text: 'Phones that use this address can no longer reach this computer through it.', yes: 'Remove', danger: true }))) return;
      const values = await ask(dialogs, `Remove ${tunnel.label}`, tunnel.remove);
      if (values) await send(() => link.computer('remote-tunnel-remove', tunnel.id, values));
    },
  };
}

const MARKS = { ok: '●', danger: '✕', muted: '○' } as const;

const rowOf = (status: RemoteStatus, tunnel: Tunnel): ListRow => {
  const { text, tone } = tunnelState(status, tunnel.id);
  return { title: tunnel.label, detail: text, mark: MARKS[tone], tone };
};

export function TunnelsView({ focused }: ViewProps): ReactNode {
  const access = useAccess();
  const tunnels = useTunnels(access.reload);
  const [selected, setSelected] = useState('cloudflare');
  const tunnel = TUNNELS.find(({ id }) => id === selected);
  const configured = !!access.status.data?.tunnels?.[selected]?.configured;
  const keys: KeyBinding[] = [];
  if (tunnel) keys.push({ key: 's', label: 'set up', run: () => void tunnels.setUp(tunnel) });
  if (tunnel && configured) keys.push({ key: 'x', label: 'remove', run: () => void tunnels.remove(tunnel) });
  useKeys(focused, keys);
  return (
    <State of={access.status}>
      {(status) => (
        <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
          <Message text="A tunnel gives this computer an address on the Internet, for phones and apps outside your network." />
          <List items={TUNNELS} keyOf={(one) => one.id} row={(one) => rowOf(status, one)} focused={focused} onSelect={(one) => setSelected(one.id)} onOpen={(one) => void tunnels.setUp(one)} />
        </box>
      )}
    </State>
  );
}
