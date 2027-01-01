// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Settings of the work that goes on with nobody there: the quota reserve by day and at night, the night's hours, what to
// do when a quota cannot be read and the time of the morning summary. Saved with ctrl+s.
import { AWAY_WORDS } from '@axiboard/shared/agents-away-unattended';
import type { UnattendedSettings } from '@axiboard/shared/remote/dto-agents-unattended';
import { useState, type ReactNode } from 'react';
import { accepted, attempt } from '../../ui/attempt';
import type { ViewProps } from '../../ui/contract';
import { useKeys, useLoaded, useShell, useUnsaved } from '../../ui/hooks';
import { Form, Message, State, type FormValues } from '../../ui/kit';
import { request } from '../agents/data';
import { settingsOf, unattendedFields } from './settings-model';

function Settings({ settings, focused }: Readonly<{ settings: UnattendedSettings; focused: boolean }>): ReactNode {
  const { link, dialogs, navigation } = useShell();
  const [changed, setChanged] = useState(false);
  useUnsaved(changed ? 'the quota reserve and morning summary' : null);
  const save = async (values: FormValues): Promise<void> => {
    const read = settingsOf(values);
    if ('error' in read) {
      dialogs.notice(read.error, 'error');
      return;
    }
    await attempt(dialogs, async () => {
      accepted(await link.request('save-unattended-settings', read.settings));
      setChanged(false);
      dialogs.notice('Saved');
    });
  };
  useKeys(focused, [{ key: 'ctrl+o', label: AWAY_WORDS.queue.toLowerCase(), run: () => navigation.open('away.main', {}) }]);
  return <Form fields={unattendedFields(settings)} focused={focused} onChange={() => setChanged(true)} onSubmit={(values) => void save(values)} onCancel={() => navigation.close()} />;
}

export function AwaySettingsView({ focused }: ViewProps): ReactNode {
  const loaded = useLoaded('unattended-settings', (link) => request(link, 'get-unattended-settings'));
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text={AWAY_WORDS.away} tone="accent" />
      <State of={loaded}>{(settings) => <Settings settings={settings} focused={focused} />}</State>
    </box>
  );
}
