// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How the skills of an agent read.
import type { AgentSkill } from '@axiboard/shared/agent-knowledge';
import type { ListRow } from '../../ui/kit';
import { plural } from './model';

export function skillRow(skill: AgentSkill): ListRow {
  const detail = [skill.on ? 'on' : 'off', skill.used ? plural(skill.used, 'use') : 'never used', skill.invalid?.length ? `${plural(skill.invalid.length, 'step')} no longer valid` : '', skill.description].filter(Boolean).join(' · ');
  if (skill.proposal) return { title: skill.proposal.name, detail: `to approve · ${detail}`, mark: '?', tone: 'warning' };
  return { title: skill.name, detail, mark: skill.on ? '●' : '○', tone: skill.on ? 'ok' : 'muted' };
}

function block(title: string, lines: readonly string[]): string {
  const listed = lines.map((line) => `- ${line}`).join('\n');
  return listed ? `**${title}**\n${listed}\n\n` : '';
}

/** The whole text to read: of the change that waits, else of the skill as it is. */
export function skillText(skill: AgentSkill): string {
  const { name, description, body } = skill.proposal ?? skill;
  return `${block('Look at these before approving', skill.warnings)}${block('No longer valid', skill.invalid ?? [])}# ${name}\n\n${description}\n\n${body}`;
}
