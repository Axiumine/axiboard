// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The questions that draft a new agent: from the user's description, in two steps, and from a project's repository.
// Nothing is made until the user creates it, with the words as they corrected them.

import { AGENT_MEMORY_TEXT_MAX, type AgentMemoryKind } from '../../../shared/src/agent-knowledge';
import { AGENT_INSTRUCTIONS_MAX, AGENT_NAME_MAX, AGENT_ROLE_MAX, type AgentCli } from '../../../shared/src/agent-profile';
import type { AgentLearnChoice, AgentLearnCommand, AgentLearnSeed } from '../../common/ipc/agents-learn-api';
import { fieldsOf } from '../../common/unknown-values';
import { Refusal } from '../session-control-messages';
import { maskSecrets } from './ask-prompt';
import { blockOf, itemsOf, jsonIn, lineOf, needed } from './learn-answer';
import { repositoryParts } from './learn-project';
import { DRAFT, PROJECT, QUESTIONS } from './learn-prompts';
import { envelope } from './learn-text';
import type { LearnDeps, LearnOutcome, LearnPlan, LearnProject } from './learn-types';

export const DESCRIPTION_MAX = 4000;
export const ANSWER_MAX = 1000;
const MOST = 10;

const runsOn = (deps: LearnDeps, cli: AgentCli | undefined): Pick<LearnPlan, 'cli' | 'model' | 'effort'> => ({ cli: cli ?? deps.defaultCli(), model: '', effort: '' });

function described(description: unknown): { text: string; masked: number } {
  if (typeof description !== 'string' || !description.trim()) throw new Refusal('Describe the agent first.');
  return maskSecrets(description.trim().slice(0, DESCRIPTION_MAX));
}

export function planQuestions(deps: LearnDeps, { description, cli }: { description: unknown; cli?: AgentCli | undefined }): LearnPlan {
  const { text, masked } = described(description);
  const finish = (answer: string): LearnOutcome => {
    const questions = itemsOf(jsonIn(answer).questions, 3).flatMap((one) => lineOf(one, 200) || []);
    needed(questions[0] ?? '');
    return { result: { kind: 'questions', questions } };
  };
  return { ...QUESTIONS, ...runsOn(deps, cli), user: envelope('DESCRIPTION', text, () => deps.randomId()), projectId: null, masked, finish };
}

function answered(answers: unknown): string {
  return itemsOf(answers, 3)
    .map((one) => {
      const { question, answer } = fieldsOf(one);
      return `Question: ${lineOf(question, 200)}\nAnswer: ${blockOf(answer, ANSWER_MAX) || '(no answer)'}`;
    })
    .join('\n\n');
}

export function planDraft(deps: LearnDeps, { description, answers, cli }: { description: unknown; answers: unknown; cli?: AgentCli | undefined }): LearnPlan {
  const { text, masked } = described(description);
  const user = [envelope('DESCRIPTION', text, () => deps.randomId()), envelope('ANSWERS', answered(answers), () => deps.randomId())].join('\n\n');
  const finish = (answer: string): LearnOutcome => {
    const made = jsonIn(answer);
    return { result: { kind: 'draft', name: needed(lineOf(made.name, AGENT_NAME_MAX)), role: lineOf(made.role, AGENT_ROLE_MAX), instructions: needed(blockOf(made.instructions, AGENT_INSTRUCTIONS_MAX)) } };
  };
  return { ...DRAFT, ...runsOn(deps, cli), user, projectId: null, masked, finish };
}

interface ProjectDraft {
  name: string;
  role: string;
  instructions: string;
  commands: AgentLearnCommand[];
  memories: AgentLearnSeed[];
}

const kindOf = (value: unknown): AgentMemoryKind => (value === 'preference' || value === 'lesson' ? value : 'fact');

/** The answer, with only what names a part that was sent as its source. */
function projectDraft(answer: string, sources: ReadonlySet<string>): ProjectDraft {
  const made = jsonIn(answer);
  const commands = itemsOf(made.commands, MOST)
    .map(fieldsOf)
    .map((one) => ({ command: lineOf(one.command, 200), purpose: lineOf(one.purpose, 200), source: lineOf(one.source, 300) }));
  const memories = itemsOf(made.memories, MOST)
    .map(fieldsOf)
    .map((one) => ({ text: lineOf(one.text, AGENT_MEMORY_TEXT_MAX), kind: kindOf(one.kind), source: lineOf(one.source, 300) }));
  return {
    name: needed(lineOf(made.name, AGENT_NAME_MAX)),
    role: lineOf(made.role, AGENT_ROLE_MAX),
    instructions: blockOf(made.instructions, AGENT_INSTRUCTIONS_MAX),
    commands: commands.filter((one) => one.command && sources.has(one.source)),
    memories: memories.filter((one) => one.text && sources.has(one.source)),
  };
}

const picked = <T>(all: readonly T[], places: readonly number[]): T[] => all.filter((_, place) => places.includes(place));

/** The agent, with the commands that were ticked at the end of its instructions and the ticked memories of this project. */
function create(deps: LearnDeps, projectId: string, draft: ProjectDraft, choice: AgentLearnChoice): { profileId: string } {
  if (choice.kind !== 'create') throw new Refusal('This is not a choice for this answer.');
  // Deleted while the answer was on screen: the agent would be made, and its memories refused.
  if (!deps.project(projectId)) throw new Refusal('There is no such project.');
  const commands = picked(draft.commands, choice.commands).map((one) => `- \`${one.command}\`: ${one.purpose} (from ${one.source})`);
  const instructions = [draft.instructions, commands.length ? `## Commands\n${commands.join('\n')}` : ''].filter(Boolean).join('\n\n');
  const profile = deps.agents.create({ name: needed(lineOf(choice.name, AGENT_NAME_MAX)), role: lineOf(choice.role, AGENT_ROLE_MAX), instructions: instructions.slice(0, AGENT_INSTRUCTIONS_MAX) });
  const hub = deps.knowledge();
  for (const { text, kind, source } of picked(draft.memories, choice.memories)) {
    hub.memories.learnt({ profileId: profile.id, projectId, sessionId: null, evidence: [`source: ${source}`], isAccepted: true }, { text, kind });
  }
  hub.changed(profile.id);
  return { profileId: profile.id };
}

export async function planProject(deps: LearnDeps, { projectId, cli }: { projectId: string; cli?: AgentCli | undefined }): Promise<LearnPlan> {
  const project: LearnProject | null = deps.project(projectId);
  if (!project) throw new Refusal('There is no such project.');
  const { parts, masked } = await repositoryParts(deps, projectId, project.folders);
  if (!parts.length) throw new Refusal('Nothing to read was found in the folders of this project.');
  const user = [`The project: ${project.name}`, ...parts.map((part) => envelope(part.name, part.text, () => deps.randomId()))].join('\n\n');
  const sources = new Set(parts.map((part) => part.name));
  const finish = (answer: string): LearnOutcome => {
    const draft = projectDraft(answer, sources);
    return { result: { kind: 'project', ...draft }, apply: (choice) => create(deps, projectId, draft, choice) };
  };
  return { ...PROJECT, ...runsOn(deps, cli), user, askedFor: deps.latestSession(projectId), projectId, masked, finish };
}
