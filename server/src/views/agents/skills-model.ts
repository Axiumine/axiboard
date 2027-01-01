// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How the skills of an agent read.
import type { AgentSkill, AgentSkillFile } from '@axiboard/shared/agent-knowledge';
import { filesTakenAway, fileSize, isNewSkill, sourceText, SKILL_WORDS } from '@axiboard/shared/agents-knowledge-skills';
import { plainText, type ListRow } from '../../ui/kit';
import { plural } from './model';

/** `command` is what runs it in a session of the agent, '' where the CLI has none. */
export function skillRow(skill: AgentSkill, command: string): ListRow {
  const detail = plainText([skill.on ? 'on' : 'off', command, skill.used ? plural(skill.used, 'use') : 'never used', skill.invalid?.length ? `${plural(skill.invalid.length, 'step')} no longer valid` : '', skill.source ? sourceText(skill.source) : '', skill.description].filter(Boolean).join(' · '));
  if (skill.proposal) return { title: plainText(skill.proposal.name), detail: `to approve · ${detail}`, mark: '?', tone: 'warning' };
  return { title: plainText(skill.name), detail, mark: skill.on ? '●' : '○', tone: skill.on ? 'ok' : 'muted' };
}

function block(title: string, lines: readonly string[]): string {
  const listed = lines.map((line) => `- ${line}`).join('\n');
  return listed ? `**${title}**\n${listed}\n\n` : '';
}

/** The files to read: those of the change that waits when it brings its own, else those of the skill. */
export const filesOf = (skill: AgentSkill): readonly AgentSkillFile[] => skill.proposal?.files ?? skill.files;

const named = (skill: AgentSkill): string[] => filesOf(skill).map(({ path, size }) => `${path} (${fileSize(size)})`);

/** A file as it is written: between two rows of marks longer than any in it. */
export function asWritten(text: string): string {
  const longest = Math.max(2, ...[...text.matchAll(/`+/g)].map(([marks]) => marks.length));
  const marks = '`'.repeat(longest + 1);
  return `${marks}\n${text}\n${marks}`;
}

/** The whole text of a skill as it is, with what to know of it first. */
export function skillReading(skill: AgentSkill): string {
  const before = [block('Look at these before approving', skill.warnings), block('No longer valid', skill.invalid ?? []), block('Files it brings: f reads one', named(skill))];
  return `${before.join('')}# ${skill.name}\n\n${skill.description}\n\n${skill.body}`;
}

/** What is said over the difference of a change that waits. */
export function proposalHead(skill: AgentSkill, proposal: NonNullable<AgentSkill['proposal']>, source: string): string {
  const title = isNewSkill(skill) ? `A new skill: ${proposal.name}` : `A change to ${skill.name}`;
  const files = named(skill);
  const gone = filesTakenAway(skill);
  return plainText(
    [`${title} · ${source}`, proposal.quote ? `From: “${proposal.quote}”` : '', skill.warnings.length ? `Look at these before approving: ${skill.warnings.join('; ')}` : '', files.length ? `Files it brings (f reads one): ${files.join(', ')}` : '', gone.length ? `${SKILL_WORDS.takesAway} ${gone.join(', ')}` : '']
      .filter(Boolean)
      .join('\n'),
  );
}
