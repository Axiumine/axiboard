// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The first step: which coding agents this computer has, by the check of the installation, and how to get one. It asks
// their version, and installs nothing.
import { FIRST_STEPS } from '@axiboard/shared/first-steps';
import { useState, type ReactNode } from 'react';
import type { ViewProps } from '../../ui/contract';
import { useKeys } from '../../ui/hooks';
import { List, Message, Scroll, useCopy, useTheme, type ListRow } from '../../ui/kit';
import { installationRow, type InstallationNow, type PartNow } from '../installers/installation';
import { StepPage } from './step-page';

const MARKS = { ok: { mark: '✓', tone: 'ok' }, fix: { mark: '!', tone: 'warning' } } as const;

const MARK_OF: ReadonlyMap<string, (typeof MARKS)[keyof typeof MARKS]> = new Map(Object.entries(MARKS));

const OTHER = { mark: '·', tone: 'muted' } as const;

/** `isOneThere`: an agent works, so that one that is missing is no problem. */
function shownAs(one: PartNow, isOneThere: boolean): PartNow {
  if (!isOneThere || one.row?.state !== 'fix') return one;
  return { ...one, row: { ...one.row, state: 'optional' } };
}

function listRow(one: PartNow): ListRow {
  return { ...installationRow(one), ...(MARK_OF.get(one.row?.state ?? '') ?? OTHER) };
}

function Said({ one, focused }: Readonly<{ one: PartNow | undefined; focused: boolean }>): ReactNode {
  const theme = useTheme();
  const row = one?.row;
  if (!row) return null;
  return (
    <Scroll focused={focused} wrap>
      <box flexDirection="column" flexShrink={0} paddingLeft={1}>
        <text fg={theme.text}>{row.text}</text>
        {row.command ? <text fg={theme.accent}>{row.command}</text> : null}
      </box>
    </Scroll>
  );
}

interface AgentsStepProps {
  readonly now: InstallationNow;
  readonly check: () => void;
  readonly focused: ViewProps['focused'];
}

export function AgentsStep({ now, check, focused }: AgentsStepProps): ReactNode {
  const copy = useCopy();
  const [selected, setSelected] = useState<string | null>(null);
  const isOneThere = now.parts.some(({ row }) => row?.state === 'ok');
  const parts = now.parts.map((one) => shownAs(one, isOneThere));
  const open = parts.find(({ part }) => part.id === selected) ?? parts[0];
  const command = open?.row?.command;
  const isSomeMissing = parts.some(({ row }) => row?.command);
  useKeys(focused, [{ key: 'r', label: 'check again', lead: true, run: check }, ...(command ? [{ key: 'c', label: 'copy command', lead: true, run: () => copy(command) }] : [])]);
  return (
    <StepPage title={FIRST_STEPS.agents.title} text={FIRST_STEPS.agents.text}>
      <box flexDirection="column" flexShrink={0} height={Math.max(1, parts.length)}>
        <List items={parts} keyOf={({ part }) => part.id} row={listRow} focused={focused} selected={open?.part.id ?? null} onSelect={({ part }) => setSelected(part.id)} empty={now.problem === null ? 'Checking…' : 'No agent was checked.'} />
      </box>
      <Said one={open} focused={false} />
      {now.problem === null ? null : <Message text={`Not everything could be checked. ${now.problem}`} tone="warning" />}
      <Message text={isSomeMissing ? 'Copy a command with c, run it in a terminal, then check again with r.' : 'Installed another one? Check again with r.'} />
    </StepPage>
  );
}
