// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The questions about what was said: memories and skills from a session, a skill's draft from one, and the lessons of
// a closed phase of the plan. What is proposed must quote the text that was sent, and waits for the user with the
// agent's other proposals.

import { AGENT_PROPOSALS_MAX, AGENT_MEMORY_TEXT_MAX, AGENT_SKILL_BODY_MAX, AGENT_SKILL_DESCRIPTION_MAX, type AgentMemoryKind } from '../../../shared/src/agent-knowledge';
import { slugOf, type AgentCli, type AgentProfile } from '../../../shared/src/agent-profile';
import type { AgentLearnProposal } from '../../common/ipc/agents-learn-api';
import { fieldsOf, messageOf } from '../../common/unknown-values';
import { Refusal } from '../session-control-messages';
import { maskSecrets } from './ask-prompt';
import { oneLine, sameWords } from './knowledge-text';
import { blockOf, itemsOf, jsonIn, lineOf, unreadable } from './learn-answer';
import { LESSONS, PROPOSALS, SKILL } from './learn-prompts';
import { conversationText, envelope, type Masked } from './learn-text';
import type { LearnDeps, LearnOutcome, LearnPhase, LearnPlan } from './learn-types';
import { checkSkill } from './skill-check';

const MOST = 5;
/** With its 'quote: ' it fits in one item of evidence. */
const QUOTE_MAX = 180;
/** A quote shorter than this would be found in any text. */
const QUOTE_MIN = 8;
/** The sessions of a phase that are read, the latest, and how much they all take. */
const PHASE_SESSIONS = 4;
const PHASE_TEXT = 40_000;
const KNOWN_TEXT = 6000;

/** Where the proposals of one answer go. */
interface Target {
  profile: AgentProfile;
  projectId: string | null;
  /** '' for the lessons of a phase, which are of many sessions and are never skills. */
  sessionId: string;
  /** What was sent: a quote must be in it. */
  sent: string;
}

/** The agent and the CLI a question about it goes to: the agent's own, unless another is named. */
export function agentPlan(deps: LearnDeps, profileId: string, cli: AgentCli | undefined): { profile: AgentProfile; runs: Pick<LearnPlan, 'cli' | 'model' | 'effort'> } {
  const profile = deps.agents.profile(profileId);
  if (!profile) throw new Refusal('There is no such agent.');
  const chosen = cli ?? profile.cli;
  const own = chosen === profile.cli;
  return { profile, runs: { cli: chosen, model: own ? profile.model : '', effort: own ? profile.effort : '' } };
}

function refuseFull(deps: LearnDeps, { id, name }: AgentProfile): void {
  if (deps.agents.waiting(id) >= AGENT_PROPOSALS_MAX) throw new Refusal(`${AGENT_PROPOSALS_MAX} proposals of ${name} wait for you already. Answer some of them first.`);
}

/** What the agent has, so that it is not proposed again. */
function known(deps: LearnDeps, profile: AgentProfile, projectId: string | null): string {
  const hub = deps.knowledge();
  const entries = hub.memories.inUse(profile.id, projectId).map((entry) => `- ${entry.text}`);
  const skills = hub.skillBook.list(profile.id).map((skill) => `- skill: ${skill.name}`);
  return [...skills, ...entries].join('\n').slice(0, KNOWN_TEXT) || '(nothing yet)';
}

const about = ({ name, role }: AgentProfile): string => ['The agent: ' + name, role].filter(Boolean).join(', ');

async function conversationOf(deps: LearnDeps, sessionId: string) {
  const session = deps.session(sessionId);
  if (!session) throw new Refusal('This session has no conversation to read yet.');
  const conversation = conversationText(await deps.messages(sessionId));
  if (!conversation.text) throw new Refusal('Nothing was said in this session yet.');
  return { session, conversation };
}

const quoted = (value: unknown, sent: string): string => {
  const quote = lineOf(value, QUOTE_MAX);
  const words = sameWords(quote);
  return words.length >= QUOTE_MIN && sameWords(sent).includes(words) ? quote : '';
};

function saveMemory(deps: LearnDeps, target: Target, item: { text: string; kind: unknown; quote: string }): AgentLearnProposal | null {
  const { profile, projectId, sessionId } = target;
  const kind: AgentMemoryKind = item.kind === 'preference' || item.kind === 'lesson' ? item.kind : 'fact';
  const made = deps.knowledge().memories.learnt({ profileId: profile.id, projectId, sessionId: sessionId || null, evidence: [`quote: ${item.quote}`] }, { text: item.text, kind });
  return made && { type: 'memory', title: made.text, quote: item.quote };
}

interface SkillItem {
  name: string;
  description: string;
  body: string;
}

/** A skill's words out of an answer; null when one is missing. */
function skillWords(item: Record<string, unknown>): SkillItem | null {
  const name = lineOf(item.name, 64);
  const description = lineOf(item.description, AGENT_SKILL_DESCRIPTION_MAX);
  const body = blockOf(item.body, AGENT_SKILL_BODY_MAX);
  return name && description && body ? { name: slugOf(name, []).slice(0, 64), description, body } : null;
}

/** One proposal of an answer, saved; null when it is not one, adds nothing or cannot wait beside another. */
function save(deps: LearnDeps, target: Target, value: unknown): AgentLearnProposal | null {
  const item = fieldsOf(value);
  const quote = quoted(item.quote, target.sent);
  if (!quote) return null;
  if (item.type !== 'skill') {
    const text = lineOf(item.text, AGENT_MEMORY_TEXT_MAX);
    return text ? saveMemory(deps, target, { text, kind: item.kind, quote }) : null;
  }
  const words = skillWords(item);
  if (!words) return null;
  try {
    const made = deps.knowledge().skillBook.propose(target.profile.id, target.sessionId, words, quote);
    return made && { type: 'skill', title: words.name, quote };
  } catch (err) {
    // A change of this skill waits already: this one is left out.
    deps.log.error('[agents] a proposed skill was left out', messageOf(err));
    return null;
  }
}

function saveAll(deps: LearnDeps, target: Target, values: unknown[]): LearnOutcome {
  const { profile } = target;
  // Deleted while the question was out: its proposals would belong to nobody.
  if (!deps.agents.profile(profile.id)) throw new Refusal('There is no such agent.');
  if (!deps.agents.isSame(profile)) throw new Refusal(`${profile.name} was reset meanwhile: nothing of this was kept.`);
  const room = Math.max(0, AGENT_PROPOSALS_MAX - deps.agents.waiting(profile.id));
  const items: AgentLearnProposal[] = [];
  // What is not valid takes no place: the next one gets it.
  for (const value of values) {
    const made = items.length < room ? save(deps, target, value) : null;
    if (made) items.push(made);
  }
  if (items.length) deps.knowledge().changed(profile.id);
  return { result: { kind: 'proposals', profileId: profile.id, items, skipped: values.length - items.length } };
}

interface AboutSession {
  sessionId: string;
  profileId: string;
  cli?: AgentCli | undefined;
}

export async function planFromSession(deps: LearnDeps, { sessionId, profileId, cli }: AboutSession): Promise<LearnPlan> {
  const { profile, runs } = agentPlan(deps, profileId, cli);
  refuseFull(deps, profile);
  const { session, conversation } = await conversationOf(deps, sessionId);
  const { projectId } = session;
  const user = [about(profile), envelope('HAS ALREADY', known(deps, profile, projectId), () => deps.randomId()), envelope('SESSION', conversation.text, () => deps.randomId())].join('\n\n');
  const target: Target = { profile, projectId, sessionId, sent: conversation.text };
  return { ...PROPOSALS, ...runs, user, askedFor: sessionId, projectId, masked: conversation.masked, finish: (answer) => saveAll(deps, target, itemsOf(jsonIn(answer).proposals, MOST)) };
}

export async function planSkill(deps: LearnDeps, { sessionId, profileId, cli }: AboutSession): Promise<LearnPlan> {
  const { profile, runs } = agentPlan(deps, profileId, cli);
  const { session, conversation } = await conversationOf(deps, sessionId);
  const user = [about(profile), envelope('SESSION', conversation.text, () => deps.randomId())].join('\n\n');
  const finish = (answer: string): LearnOutcome => {
    const words = skillWords(jsonIn(answer));
    if (!words) throw unreadable();
    return { result: { kind: 'skill', profileId: profile.id, draft: words, warnings: checkSkill(words.description, words.body) } };
  };
  return { ...SKILL, ...runs, user, askedFor: sessionId, projectId: session.projectId, masked: conversation.masked, finish };
}

/** What the sessions of a phase said, the latest ones, within a share each. */
async function phaseSessions(deps: LearnDeps, ids: readonly string[]): Promise<Masked> {
  const latest = ids.filter((id) => deps.session(id)).slice(-PHASE_SESSIONS);
  const parts: string[] = [];
  let masked = 0;
  for (const id of latest) {
    const said = conversationText(await deps.messages(id), Math.floor(PHASE_TEXT / latest.length));
    // A title is often the first message: it is masked as the rest.
    const title = maskSecrets(deps.session(id)?.title ?? '');
    masked += said.masked + (said.text ? title.masked : 0);
    if (said.text) parts.push(`### Session: ${oneLine(title.text)}\n${said.text}`);
  }
  return { text: parts.join('\n\n'), masked };
}

const phaseText = ({ title, items }: LearnPhase): string => [`Phase: ${title}`, ...items.map((item) => `- [${item.done ? 'x' : ' '}] ${item.text}`)].join('\n');

export async function planLessons(deps: LearnDeps, { projectId, phaseId, profileId, cli }: { projectId: string; phaseId: string; profileId: string; cli?: AgentCli | undefined }): Promise<LearnPlan> {
  const { profile, runs } = agentPlan(deps, profileId, cli);
  refuseFull(deps, profile);
  const phase = deps.phase(projectId, phaseId);
  if (!phase) throw new Refusal('There is no such phase.');
  if (!phase.isClosed) throw new Refusal('Lessons are drawn from a phase that is done or archived.');
  const sessions = await phaseSessions(deps, phase.sessionIds);
  const plan = conversationText([{ role: 'user', text: phaseText(phase) }]);
  const sent = [plan.text, sessions.text].join('\n\n');
  const parts = [about(profile), envelope('HAS ALREADY', known(deps, profile, projectId), () => deps.randomId()), envelope('PHASE', plan.text, () => deps.randomId())];
  if (sessions.text) parts.push(envelope('SESSIONS', sessions.text, () => deps.randomId()));
  const target: Target = { profile, projectId, sessionId: '', sent };
  const finish = (answer: string): LearnOutcome => {
    const lessons = itemsOf(jsonIn(answer).lessons, MOST).map((one) => ({ ...fieldsOf(one), type: 'memory', kind: 'lesson' }));
    return saveAll(deps, target, lessons);
  };
  return { ...LESSONS, ...runs, user: parts.join('\n\n'), askedFor: deps.latestSession(projectId), projectId, masked: plan.masked + sessions.masked, finish };
}
