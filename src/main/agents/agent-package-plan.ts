// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What an import will make, whether it comes from an agent's folder or from a subagent's file: what is shown to the
// user is made from it, and only it is written. Its texts are checked and cleaned of secrets here. Pure.

import type { AgentActionDraft } from '../../../shared/src/agent-knowledge';
import { agentEffortFits, readAgentDraft, type AgentCli, type AgentDraft } from '../../../shared/src/agent-profile';
import type { AgentImportPreview, AgentPackageFile } from '../../common/ipc/agents-package-api';
import { messageOf } from '../../common/unknown-values';
import type { WholeAgent, WholeMemory } from './agent-package-whole-parse';
import { Refusal } from '../session-control-messages';
import type { SkillWords } from './agent-skills';
import { maskSecrets } from './ask-prompt';
import { maskShapes } from './secret-shapes';
import { checkFiles } from './skill-check';

/** An entry that will wait for a yes; with a place, it is not of everywhere. */
export type PlannedMemory = Pick<WholeMemory, 'text' | 'kind'> & Partial<Pick<WholeMemory, 'project' | 'repository'>>;

export interface ImportPlan {
  draft: AgentDraft & { name: string; role: string; cli: AgentCli; model: string; effort: string; instructions: string };
  actions: Pick<AgentActionDraft, 'name' | 'prompt' | 'opens'>[];
  skills: SkillWords[];
  memory: PlannedMemory[];
  /** With a complete export: what brings the agent back as it was. */
  whole: WholeAgent | null;
  /** The agent of the catalog its instructions come from, for the notice of their licence. */
  textsFrom: string | null;
  notes: string[];
}

/** What the computer has to run an agent with. */
export interface Runners {
  defaultCli(): AgentCli;
  isCliEnabled(cli: string): boolean;
  /** The models Codex says it has; none when it never said. */
  codexModels(): readonly string[];
}

const CLAUDE_MODEL = /^(?:(?:sonnet|opus|haiku|fable|opusplan)|claude-[\w.-]{1,100})(?:\[1m])?$/;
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
    if (read !== undefined) return read;
  } catch (err) {
    throw new Refusal(`The agent cannot be imported. ${messageOf(err)}.`);
  }
  throw new Refusal(`The agent cannot be imported. The ${key} is missing.`);
}

const NONE_SHIPPED: ReadonlySet<string> = new Set();

function noted(shown: string, { text, masked }: { text: string; masked: number }, notes: string[]): string {
  if (masked) notes.push(`Secrets masked in ${shown}: ${masked}.`);
  return text;
}

/** A text of the source with its secrets masked, and a note of it. One of `shipped`, which the app has too, holds none. */
export function cleaned(shown: string, text: string, notes: string[], shipped = NONE_SHIPPED): string {
  return shipped.has(text) ? text : noted(shown, maskSecrets(text), notes);
}

/** The same for a text of a skill, which may be code: only what is a secret by its shape. */
export const cleanedSkill = (shown: string, text: string, notes: string[]): string => noted(shown, maskShapes(text), notes);

function manifestShown({ draft, actions, whole }: ImportPlan): AgentPackageFile {
  // The instructions have a file of their own.
  const rest: AgentDraft = { ...draft };
  delete rest.instructions;
  return { path: 'agent.json', text: `${JSON.stringify({ ...rest, ...whole?.settings, actions }, null, 2)}\n` };
}

const placeShown = ({ project, repository }: PlannedMemory): string => (project?.name || repository ? ` (${project?.name || repository})` : '');

const skillShown = ({ name, description, body, files = [] }: SkillWords, folder: string): AgentPackageFile[] => [{ path: `${folder}/${name}/SKILL.md`, text: `---\nname: ${name}\ndescription: ${description}\n---\n\n${body}` }, ...files.map((file) => ({ path: `${folder}/${name}/${file.path}`, text: file.text }))];

/** What only a complete export brings: the changes of skills that wait, every memory, and the earlier instructions. */
function wholeShown({ skills, revisions }: WholeAgent): AgentPackageFile[] {
  const waiting = skills.flatMap(({ words, waiting: change }) => (words && change ? skillShown(change, 'waiting-skills') : []));
  return [...waiting, ...(revisions.length ? [{ path: 'history.json', text: `${JSON.stringify(revisions, null, 2)}\n` }] : [])];
}

function filesOf(plan: ImportPlan): AgentPackageFile[] {
  const memory = (plan.whole?.memory ?? plan.memory).map((entry) => `- [${entry.kind}] ${entry.text}${placeShown(entry)}`).join('\n');
  return [manifestShown(plan), { path: 'INSTRUCTIONS.md', text: plan.draft.instructions }, ...plan.skills.flatMap((skill) => skillShown(skill, 'skills')), ...(plan.whole ? wholeShown(plan.whole) : []), ...(memory ? [{ path: 'memory.md', text: memory }] : [])];
}

/** What to look at in the texts before approving the agent, each thing once with the files it is in. */
function warningsOf(files: readonly AgentPackageFile[], { actions }: ImportPlan): string[] {
  // In agent.json a prompt is one line with its new lines escaped: each is looked at as it will run too.
  const asRun = actions.map((action) => action.prompt).join('\n');
  return checkFiles(files.map((file) => (file.path === 'agent.json' ? { ...file, text: `${file.text}\n${asRun}` } : file)));
}

export function previewOf(plan: ImportPlan, token: string): AgentImportPreview {
  const { name, role, cli, model, effort } = plan.draft;
  const files = filesOf(plan);
  return { token, name, role, cli, model, effort, files, warnings: warningsOf(files, plan), notes: plan.notes, isWhole: plan.whole !== null };
}
