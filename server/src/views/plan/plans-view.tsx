// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Plans": the plan files the CLIs wrote, grouped by project. Enter reads one, "a" adds its steps to a project's plan.
import type { Plan } from '@axiboard/shared/plans-list-model';
import { useState, type ReactNode } from 'react';
import type { KeyBinding, ViewProps } from '../../ui/contract';
import { useKeys, useLoaded, useShell } from '../../ui/hooks';
import { List, MarkdownText, State } from '../../ui/kit';
import { useNow } from '../attempt';
import { planRows, planListRow, type PlanFileRow } from './plans-model';
import { useAdopt, usePlanText } from './use-plans';

function Reader({ plan, focused }: Readonly<{ plan: Plan; focused: boolean }>): ReactNode {
  const loaded = usePlanText(plan);
  return <State of={loaded}>{(text) => <MarkdownText content={text} focused={focused} />}</State>;
}

function keysOf(plan: Plan | undefined, open: boolean, { adopt, close }: { adopt: (plan: Plan) => void; close: () => void }): KeyBinding[] {
  const keys: KeyBinding[] = plan ? [{ key: 'a', label: 'adopt', run: () => adopt(plan) }] : [];
  return open ? [...keys, { key: 'escape', label: 'back', run: close }] : keys;
}

function Plans({ plans, focused }: Readonly<{ plans: readonly Plan[]; focused: boolean }>): ReactNode {
  const { link } = useShell();
  const adopt = useAdopt();
  const now = useNow();
  const [selected, setSelected] = useState<string | null>(null);
  const [reading, setReading] = useState<Plan | null>(null);
  const rows = planRows(plans, now);
  const current = rows.find((row): row is Extract<PlanFileRow, { kind: 'plan' }> => row.kind === 'plan' && row.key === selected)?.plan;
  const shown = reading ?? current;
  const offered = shown && link.has('adopt-plan') ? shown : undefined;
  useKeys(focused, keysOf(offered, !!reading, { adopt: (plan) => void adopt(plan), close: () => setReading(null) }));
  if (reading) return <Reader plan={reading} focused={focused} />;
  return <List items={rows} keyOf={(row) => row.key} row={(row) => planListRow(row, now)} focused={focused} onSelect={(row) => setSelected(row.key)} onOpen={(row) => row.kind === 'plan' && setReading(row.plan)} filterable empty="No plans yet." />;
}

export function PlansView({ focused }: ViewProps): ReactNode {
  const loaded = useLoaded('plan-files', (link) => link.request('get-plans'));
  return <State of={loaded}>{(plans) => <Plans plans={plans} focused={focused} />}</State>;
}
