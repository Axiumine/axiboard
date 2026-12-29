// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Apps outside Axiboard": whether they may use Axiboard's tools, at which address, and which app may do what.
import type { ExternalAppsState, ExternalClient, NewClient } from '../../../../src/common/external-apps';
import { useState, type ReactNode } from 'react';
import type { KeyBinding, ViewProps } from '../../ui/contract';
import { useCopy } from '../../ui/clipboard';
import { useKeys } from '../../ui/hooks';
import { List, Message, Scroll, State, useTheme, type ListRow } from '../../ui/kit';
import { useNow } from '../attempt';
import { connectLines, describeClient, missingAddress, TUNNEL_NAMES } from './apps-model';
import { useApps } from './use-apps';

type Apps = ReturnType<typeof useApps>;

function keysOf(apps: Apps, client: ExternalClient | undefined, copy: (text: string) => void): KeyBinding[] {
  const state = apps.apps.data;
  const { made } = apps;
  if (made) {
    return [
      { key: 'escape', label: 'done', run: apps.forget },
      { key: 'c', label: 'copy header', run: () => copy(`Bearer ${made.token}`) },
    ];
  }
  if (!state) return [];
  const keys: KeyBinding[] = [
    { key: 't', label: state.isOn ? 'turn off' : 'turn on', run: () => void apps.toggle(state) },
    { key: 'n', label: 'add an app', run: () => void apps.add(state) },
  ];
  if (!client) return keys;
  keys.push({ key: 'e', label: 'edit', run: () => void apps.edit(client, state) });
  keys.push({ key: 'r', label: 'new token', run: () => void apps.renew(client) });
  keys.push({ key: 'x', label: 'remove', run: () => void apps.remove(client) });
  return keys;
}

function Token({ made, state, focused }: Readonly<{ made: NewClient; state: ExternalAppsState; focused: boolean }>): ReactNode {
  const theme = useTheme();
  return (
    <Scroll focused={focused}>
      <box flexDirection="column" flexShrink={0} paddingLeft={1}>
        {connectLines(made, state.addresses).map((line, at) => (
          <text key={at} fg={at === 1 ? theme.warning : theme.text}>
            {line}
          </text>
        ))}
      </box>
    </Scroll>
  );
}

function Addresses({ state }: Readonly<{ state: ExternalAppsState }>): ReactNode {
  const missing = missingAddress(state);
  return (
    <box flexDirection="column" flexShrink={0}>
      {state.addresses.map(({ tunnel, url, isUp }) => (
        <Message key={tunnel} text={`Address through ${TUNNEL_NAMES[tunnel]}: ${url} (${isUp ? 'it answers now' : 'it does not answer now'})`} />
      ))}
      {missing ? <Message text={missing} tone="warning" /> : null}
    </box>
  );
}

function Clients({ state, focused, onSelect }: Readonly<{ state: ExternalAppsState; focused: boolean; onSelect: (client: ExternalClient) => void }>): ReactNode {
  const now = useNow();
  const row = (client: ExternalClient): ListRow => ({ title: client.name, detail: describeClient(client, now) });
  return <List items={state.clients} keyOf={(client) => client.id} row={row} focused={focused} onSelect={onSelect} empty="No app yet." />;
}

export function AppsView({ focused }: ViewProps): ReactNode {
  const apps = useApps();
  const [selected, setSelected] = useState<string | null>(null);
  const clients = apps.apps.data?.clients ?? [];
  const client = clients.find(({ id }) => id === selected) ?? clients[0];
  const copy = useCopy();
  useKeys(focused, keysOf(apps, client, copy));
  return (
    <State of={apps.apps}>
      {(state) =>
        apps.made ? (
          <Token made={apps.made} state={state} focused={focused} />
        ) : (
          <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
            <Message text={state.isOn ? 'On: apps outside Axiboard may use its tools from the Internet.' : 'Off: no app outside Axiboard may use its tools.'} tone={state.isOn ? 'ok' : 'muted'} />
            <Addresses state={state} />
            <Clients state={state} focused={focused} onSelect={(one) => setSelected(one.id)} />
          </box>
        )
      }
    </State>
  );
}
