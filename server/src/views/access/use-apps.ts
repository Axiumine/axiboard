// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The apps outside Axiboard and what is done with them. A new token is kept only here, on screen: it is never logged and
// cannot be read again.
import type { ExternalAppsState, ExternalClient, NewClient } from '../../../../src/common/external-apps';
import { useState } from 'react';
import { useLoaded, useShell } from '../../ui/hooks';
import { attempt } from '../attempt';
import { askSpec, NEW_APP } from './app-form';
import { appsOf, newClientOf } from './apps-model';

export function useApps() {
  const { link, dialogs } = useShell();
  const apps = useLoaded('external-apps', async (engine) => appsOf(await engine.computer('external-apps-state')));
  const [made, setMade] = useState<NewClient | null>(null);
  const act = async (ask: () => unknown): Promise<void> => {
    await attempt(dialogs, async () => {
      const answer: unknown = await ask();
      const fresh = newClientOf(answer);
      if (fresh) setMade(fresh);
      return answer;
    });
    apps.reload();
  };
  return {
    apps,
    made,
    forget: () => setMade(null),
    toggle: (state: ExternalAppsState) => act(() => link.computer('external-apps-set-on', !state.isOn)),
    add: async (state: ExternalAppsState): Promise<void> => {
      const spec = await askSpec(dialogs, NEW_APP, state.projects);
      if (spec) await act(() => link.computer('external-apps-add', { ...spec }));
    },
    edit: async (client: ExternalClient, state: ExternalAppsState): Promise<void> => {
      const spec = await askSpec(dialogs, client, state.projects);
      if (spec) await act(() => link.computer('external-apps-update', client.id, { ...spec }));
    },
    renew: async (client: ExternalClient): Promise<void> => {
      if (await dialogs.confirm({ title: `Give ${client.name} a new token?`, text: 'The one it has stops working at once, and what it is doing now is stopped.', yes: 'New token', danger: true })) await act(() => link.computer('external-apps-renew', client.id));
    },
    remove: async (client: ExternalClient): Promise<void> => {
      if (await dialogs.confirm({ title: `Remove ${client.name}?`, text: 'Its token stops working at once. The sessions it started go on.', yes: 'Remove', danger: true })) await act(() => link.computer('external-apps-remove', client.id));
    },
  };
}
