// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The reviews a project asks before a change lands, as rows: one for every change, then one by path, as a CODEOWNERS file
// does with people.
import type { AgentProfileRow } from '@axiboard/shared/agent-profile';
import type { AgentLandingRule } from '@axiboard/shared/remote/dto-agents-review';
import type { ListRow } from '../../ui/kit';
import { plainText } from '../../ui/plain-text';
import { agentName } from './names';

export type RuleRow = { readonly kind: 'always'; readonly id: 'always'; readonly profileId: string } | { readonly kind: 'path'; readonly id: string; readonly rule: AgentLandingRule } | { readonly kind: 'add'; readonly id: 'add' };

/** A rule of no pattern holds for every change. */
const always = (rules: readonly AgentLandingRule[]): string => rules.find((rule) => !rule.pattern)?.profileId ?? '';

export function ruleRows(rules: readonly AgentLandingRule[]): RuleRow[] {
  const paths = rules.filter((rule) => rule.pattern).map((rule, at): RuleRow => ({ kind: 'path', id: `path:${at}`, rule }));
  return [{ kind: 'always', id: 'always', profileId: always(rules) }, ...paths, { kind: 'add', id: 'add' }];
}

export function ruleRow(row: RuleRow, agents: readonly AgentProfileRow[]): ListRow {
  if (row.kind === 'add') return { title: 'Add a reviewer for paths…', mark: '+', tone: 'accent' };
  if (row.kind === 'path') return { title: `${plainText(row.rule.pattern)} › ${agentName(agents, row.rule.profileId)}` };
  return { title: `Reviewer of every change: ${row.profileId ? agentName(agents, row.profileId) : 'Nobody'}` };
}

/** The rules with this reviewer of every change; '' for nobody. */
export function withAlways(rules: readonly AgentLandingRule[], profileId: string): AgentLandingRule[] {
  const paths = rules.filter((rule) => rule.pattern);
  return profileId ? [...paths, { pattern: '', profileId }] : paths;
}
