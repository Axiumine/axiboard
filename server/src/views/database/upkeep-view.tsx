// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The room the computer's database takes, and compacting it.
import { useState, type ReactNode } from 'react';
import { COMPACT_HELP, spaceText } from '@axiboard/shared/maintenance-text';
import type { ViewProps } from '../../ui/contract';
import { useKeys, useLoaded, useShell } from '../../ui/hooks';
import { Message, State } from '../../ui/kit';
import { launch } from '../processes/deps';
import { compactNow } from './actions';
import { readSpace } from './data';

export function UpkeepView({ focused }: ViewProps): ReactNode {
  const { link, dialogs } = useShell();
  const space = useLoaded('database:space', readSpace, ['database-changed']);
  const [said, setSaid] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const compacting = busy || space.data?.compacting === true;
  const compact = (): void => {
    setBusy(true);
    setSaid(null);
    launch(
      dialogs,
      compactNow({ link, dialogs }).then((text) => {
        setSaid(text);
        setBusy(false);
        space.reload();
      }),
    );
  };
  useKeys(focused, space.data && !compacting ? [{ key: 'c', label: 'compact now', run: compact }] : []);
  return (
    <State of={space}>
      {(data) => (
        <box flexDirection="column" flexShrink={0}>
          <Message text={spaceText(data)} tone="text" />
          <Message text={COMPACT_HELP} />
          {compacting ? <Message text="Compacting…" tone="accent" /> : null}
          {said ? <Message text={said} tone="ok" /> : null}
        </box>
      )}
    </State>
  );
}
