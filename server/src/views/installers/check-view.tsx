// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Whether what Axiboard works with on this computer is in order, with the commands to copy.
import { INSTALLATION_HELP, type InstallationPart } from '@axiboard/shared/installation';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import type { ViewProps } from '../../ui/contract';
import { useKeys, useLoaded, useShell } from '../../ui/hooks';
import { List, Message, Split, State, useCopy, type Tone } from '../../ui/kit';
import { Detail } from './detail';
import { checkAll, installationHead, installationRow, readParts, startChecking, withAnswer, type InstallationNow, type PartNow } from './installation';

/** What the answers so far say, and a way to ask again. */
function useChecks(parts: readonly InstallationPart[]): { now: InstallationNow; check: () => void } {
  const { link } = useShell();
  const [now, setNow] = useState(() => startChecking(parts, null));
  const check = useCallback(() => {
    setNow((was) => startChecking(parts, was));
    checkAll(link, parts, (answer) => setNow((was) => withAnswer(was, answer)));
  }, [link, parts]);
  useEffect(check, [check]);
  return { now, check };
}

const toneOf = ({ row, isWaiting }: PartNow): Tone => {
  if (isWaiting || !row) return 'muted';
  if (row.state === 'ok') return 'ok';
  return row.state === 'fix' ? 'warning' : 'muted';
};

function PartDetail({ one, focused }: { readonly one: PartNow | undefined; readonly focused: boolean }): ReactNode {
  if (!one) return <Message text="No part selected" />;
  const lines = [one.row?.text, one.row?.command].filter((line): line is string => !!line);
  return <Detail title={one.part.label} lines={lines} focused={focused} />;
}

function Checks({ parts, focused }: { readonly parts: readonly InstallationPart[]; readonly focused: boolean }): ReactNode {
  const { now, check } = useChecks(parts);
  const copy = useCopy();
  const [selected, setSelected] = useState<string | null>(null);
  const [side, setSide] = useState<'left' | 'right'>('left');
  const open = now.parts.find(({ part }) => part.id === selected);
  const command = open?.row?.command;
  useKeys(focused, [{ key: 'r', label: 'check again', run: check }, ...(command ? [{ key: 'c', label: 'copy command', run: () => copy(command) }] : []), { key: 'tab', label: 'side', run: () => setSide(side === 'left' ? 'right' : 'left') }]);
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text={installationHead(now)} tone="text" />
      <Message text={INSTALLATION_HELP} />
      <Split
        side={side}
        onSide={setSide}
        left={<List items={now.parts} keyOf={({ part }) => part.id} row={(one) => ({ ...installationRow(one), mark: '●', tone: toneOf(one) })} focused={focused && side === 'left'} onSelect={({ part }) => setSelected(part.id)} />}
        right={<PartDetail one={open} focused={focused && side === 'right'} />}
      />
    </box>
  );
}

export function CheckView({ focused }: ViewProps): ReactNode {
  const parts = useLoaded('installation-parts', readParts);
  return <State of={parts}>{(data) => <Checks parts={data} focused={focused} />}</State>;
}
