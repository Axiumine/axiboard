// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What an import will make, whether it comes from an agent's folder or from a subagent's file: what is shown to the
// user is made from it, and only it is written. Its texts are checked and cleaned of secrets here. Pure.

import type { AgentActionDraft, AgentMemoryKind } from '../../../shared/src/agent-knowledge';
import { agentEffortFits, readAgentDraft, type AgentCli, type AgentDraft } from '../../../shared/src/agent-profile';
import type { AgentImportPreview, AgentPackageFile } from '../../common/ipc/agents-package-api';
import { messageOf } from '../../common/unknown-values';
import { Refusal } from '../session-control-messages';
import type { SkillWords } from './agent-skills';
import { maskSecrets } from './ask-prompt';
import { checkSkill } from './skill-check';

export interface ImportPlan {
  draft: AgentDraft & { name: string; role: string; cli: AgentCli; model: string; effort: string; instructions: string };
  actions: Pick<AgentActionDraft, 'name' | 'prompt' | 'opens'>[];
  skills: SkillWords[];
  memory: { text: string; kind: AgentMemoryKind }[];
  notes: string[];
}

/** What the computer has to run an agent with. */
export interface Runners {
  defaultCli(): AgentCli;
  isCliEnabled(cli: string): boolean;
  /** The models Codex says it has; none when it never said. */
  codexModels(): readonly string[];
}

const CLAUDE_MODEL = /^(?:(?:sonnet|opus|haiku|fable|opusplan)|claude-[\w.-]{1,100})(?:\[1m\])?$/;
const ANY_MODEL = /^[a-z\d][\w.:-]{0,199}$/i;

function hasModel(cli: AgentCli, model: string, runners: Runners): boolean {
  if (cli === 'claude') return CLAUDE_MODEL.test(model);
  // OpenCode's list is only known to a running OpenCode: its models are provider/model.
  if (cli === 'opencode') return model.indexOf('/') > 0;
  const known = runners.codexModels();
  return known.length ? known.includes(model) : ANY_MODEL.test(model);
}

/** The CLI, model and effort as this computer can run them; what is not there goes back to the default, and is told. */
export function runsWith(wanted: { cli: AgentCli | null; model: string; effort: string }, runners: Runners): { cli: AgentCli; model: string; effort: string; notes: string[] } {
  if (wanted.cli === null || !runners.isCliEnabled(wanted.cli)) {
    const cli = runners.defaultCli();
    return { cli, model: '', effort: '', notes: [`${wanted.cli ?? 'Its CLI'} is not on: it runs with ${cli} and the default model.`] };
  }
  const { cli, model, effort } = wanted;
  const notes: string[] = [];
  const isModel = !model || hasModel(cli, model, runners);
  if (!isModel) notes.push(`${cli} has no model "${model}": it gets the default.`);
  const isEffort = !effort || agentEffortFits(cli, effort);
  if (!isEffort) notes.push(`${cli} has no effort "${effort}": it gets the default.`);
  return { cli, model: isModel ? model : '', effort: isEffort ? effort : '', notes };
}

/** One setting of a profile as a draft takes it, or a refusal that says which. */
export function setting<Key extends keyof AgentDraft>(key: Key, value: unknown): NonNullable<AgentDraft[Key]> {
  try {
    const read = readAgentDraft({ [key]: value })[key];
    if (read === undefined) throw new Error(`The ${key} is missing`);
    return read;
  } catch (err) {
    throw new Refusal(`The agent cannot be imported. ${messageOf(err)}.`);
  }
}

/** A text of the source with its secrets masked, and a note of it. */
export function cleaned(shown: string, text: string, notes: string[]): string {
  const masked = maskSecrets(text);
  if (masked.masked) notes.push(`Secrets masked in ${shown}: ${masked.masked}.`);
  return masked.text;
}

function manifestShown({ draft, actions }: ImportPlan): AgentPackageFile {
  // The instructions have a file of their own.
  const rest: AgentDraft = { ...draft };
  delete rest.instructions;
  return { path: 'agent.json', text: `${JSON.stringify({ ...rest, actions }, null, 2)}\n` };
}

function filesOf(plan: ImportPlan): AgentPackageFile[] {
  const memory = plan.memory.map((entry) => `- [${entry.kind}] ${entry.text}`).join('\n');
  return [manifestShown(plan), { path: 'INSTRUCTIONS.md', text: plan.draft.instructions }, ...plan.skills.map((skill) => ({ path: `skills/${skill.name}/SKILL.md`, text: `---\nname: ${skill.name}\ndescription: ${skill.description}\n---\n\n${skill.body}` })), ...(memory ? [{ path: 'memory.md', text: memory }] : [])];
}

/** What to look at in the texts before approving the agent, each with its file. */
function warningsOf(files: readonly AgentPackageFile[], { actions }: ImportPlan): string[] {
  return files.flatMap(({ path, text }) => {
    // In agent.json a prompt is one line with its new lines escaped: each is looked at as it will run too.
    const prompts = path === 'agent.json' ? actions.map((action) => action.prompt) : [];
    return checkSkill(text, ...prompts).map((warning) => `${path}: ${warning}`);
  });
}

export function previewOf(plan: ImportPlan, token: string): AgentImportPreview {
  const { name, role, cli, model, effort } = plan.draft;
  const files = filesOf(plan);
  return { token, name, role, cli, model, effort, files, warnings: warningsOf(files, plan), notes: plan.notes };
}
