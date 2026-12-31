// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How the skills of an agent read.
import type { AgentSkill, AgentSkillFile } from '@axiboard/shared/agent-knowledge';
import { filesTakenAway, fileSize } from '@axiboard/shared/agents-knowledge-skills';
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

/** The files to read: those of the change that waits when it brings its own, else those of the skill. */
export const filesOf = (skill: AgentSkill): readonly AgentSkillFile[] => skill.proposal?.files ?? skill.files;

/** A file as it is written: between two rows of marks longer than any in it. */
export function asWritten(text: string): string {
  const longest = Math.max(2, ...[...text.matchAll(/`+/g)].map(([marks]) => marks.length));
  const marks = '`'.repeat(longest + 1);
  return `${marks}\n${text}\n${marks}`;
}

/** The whole text to read: of the change that waits, else of the skill as it is. */
export function skillText(skill: AgentSkill): string {
  const { name, description, body } = skill.proposal ?? skill;
  const files = filesOf(skill).map(({ path, size }) => `${path} (${fileSize(size)})`);
  const before = [block('Look at these before approving', skill.warnings), block('No longer valid', skill.invalid ?? []), block('Files it brings: f reads one', files), block('Files it takes away', filesTakenAway(skill))];
  return `${before.join('')}# ${name}\n\n${description}\n\n${body}`;
}
