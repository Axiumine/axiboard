// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a paired device may send about the agents (remote-agents-*.ts), checked before the engine hears of it: one check
// per parameter, with the engine's own limits, and no field that is not listed here. The engine keeps every rule of its
// own (what exists, what may start, what was seen before it is changed or sent).

import { AGENT_ACTION_PROMPT_MAX, AGENT_EVIDENCE_MAX, AGENT_EVIDENCE_TEXT_MAX, AGENT_MEMORY_TEXT_MAX, AGENT_SKILL_BODY_MAX, AGENT_SKILL_DESCRIPTION_MAX, AGENT_SKILL_NAME_MAX } from '../../shared/src/agent-knowledge';
import { AGENT_CLIS, AGENT_COLORS, AGENT_ICONS, AGENT_INSTRUCTIONS_MAX, AGENT_NAME_MAX, AGENT_ROLE_MAX, AGENT_TOOL_GROUPS } from '../../shared/src/agent-profile';
import { ASK_QUESTION_MAX, ASK_SELECTION_MAX } from '../../shared/src/agents-ask-model';
import { TRIAL_EXPECTATIONS_MAX, TRIAL_MINUTES_MAX, TRIAL_NAME_MAX, TRIAL_REQUEST_MAX, TRIAL_TEXT_MAX } from '../../shared/src/agent-trials';
import { CODEX_APPROVAL_POLICIES, CODEX_SANDBOX_MODES, PERMISSION_MODES } from '../../shared/src/session-config';
import type { SignalKind } from '../../shared/src/activity-types';
import { isList } from '../common/unknown-values';
import { AGENT_ACTION_NAME_MAX } from './agents/agent-actions';
import { MOST_BYTES } from './agents/agent-package-read';
import { MOST_IMPORTED } from './agents/knowledge-ipc';
import { ANSWER_MAX, DESCRIPTION_MAX } from './agents/learn-new-agent';
import { MOST_ITEMS, MOST_PARALLEL } from './agents/night-choices';
import { PROMPT_MAX, TITLE_MAX } from './agents/quality/duel';
import { ROLE } from './agents/quality/ipc';
import { PATTERN_MAX, RULES_MAX } from './agents/quality/landing';
import { MOST_READ } from './agents/references';
import { CLOCK } from './agents/unattended-settings';
import { arrayOf, fields, isBool, isInt, isPath, isPlainObject, isString, isText, oneOf, optional, type Check } from './remote-checks';

const orNull =
  (check: Check): Check =>
  (v) =>
    v === null || check(v);

export const isId = isString(200);
export const isIdOrNull = orNull(isId);
export const isCount = isInt(0, Number.MAX_SAFE_INTEGER);
export { isBool, isPath };
export const isOptionalPath = optional(isPath);
export const isOptionalBool = optional(isBool);
const isCli = oneOf(...AGENT_CLIS);

// Profiles

const values = (choices: readonly { value: unknown }[]): unknown[] => choices.map(({ value }) => value);

const isPermissions = fields({
  permissionMode: oneOf(...values(PERMISSION_MODES)),
  codexSandbox: oneOf(...values(CODEX_SANDBOX_MODES)),
  codexApproval: oneOf(...values(CODEX_APPROVAL_POLICIES)),
  dangerouslySkipPermissions: isBool,
});

const draftFields: Record<string, Check> = {
  name: isText(AGENT_NAME_MAX),
  role: isText(AGENT_ROLE_MAX),
  instructions: isText(AGENT_INSTRUCTIONS_MAX),
  cli: isCli,
  model: isText(200),
  effort: isText(60),
  claudeConfigDir: isText(1024),
  permissions: isPermissions,
  toolGroups: orNull(arrayOf(oneOf(...AGENT_TOOL_GROUPS), AGENT_TOOL_GROUPS.length)),
  callable: isBool,
  proposes: isBool,
  icon: oneOf(...AGENT_ICONS),
  color: oneOf(...AGENT_COLORS),
};
export const isAgentDraft = fields(draftFields);
export const isNewAgent = fields({ ...draftFields, templateId: isId });
export const isAgentStatus = oneOf('active', 'archived');
export const isDefaultScope = oneOf('project', 'track');

// Memory, skills and actions

/** A network path (\\server\share) would make a Windows computer sign in to a server a device names. */
const isEvidence: Check = (v) => isString(AGENT_EVIDENCE_TEXT_MAX)(v) && !/^\s*["'`]?[\\/]{2}/.test(String(v));
const memoryFields: Record<string, Check> = {
  text: isText(AGENT_MEMORY_TEXT_MAX),
  kind: oneOf('fact', 'preference', 'lesson'),
  projectId: isIdOrNull,
  repository: orNull(isString(4096)),
  pinned: isBool,
  evidence: arrayOf(isEvidence, AGENT_EVIDENCE_MAX),
};
export const isMemoryDraft = fields(memoryFields, ['text']);
export const isMemoryChange = fields(memoryFields);
const skillWords = { name: isText(AGENT_SKILL_NAME_MAX), description: isText(AGENT_SKILL_DESCRIPTION_MAX), body: isText(AGENT_SKILL_BODY_MAX) };
export const isSkillDraft = fields({ ...skillWords, id: isId }, ['name', 'description', 'body']);
export const isSkillSeen = fields({ ...skillWords, filesHash: isText(64) }, ['name', 'description', 'body']);
export const isActionDraft = fields({ id: isId, name: isText(AGENT_ACTION_NAME_MAX), prompt: isText(AGENT_ACTION_PROMPT_MAX), opens: oneOf('ask', 'session'), shortcut: isText(100) }, ['name', 'prompt']);
export const isSkillPaths = arrayOf(isPath, MOST_IMPORTED);
export const isFileOrNull = orNull(isPath);
export const isFileText = isText(MOST_READ);
const SIGNALS: readonly SignalKind[] = ['repeated-command', 'failing-tool', 'retried', 'throwaway-script', 'reread-file', 'large-output'];
export const isLearning = fields({ projectId: isId, kind: oneOf(...SIGNALS), subject: isString(4096) }, ['projectId', 'kind', 'subject']);

// Ask an agent

const askedFrom = { profileId: isId, selection: isText(ASK_SELECTION_MAX), fromSessionId: isIdOrNull };
export const isAskPreview = fields(askedFrom, ['profileId', 'selection', 'fromSessionId']);
export const isAsk = fields({ ...askedFrom, question: isText(ASK_QUESTION_MAX), projectId: isIdOrNull, mayRead: isBool, readOnly: isBool, actionId: isId }, ['profileId', 'question', 'selection', 'fromSessionId', 'projectId', 'mayRead', 'readOnly']);
/** A device takes the text into its own box and sends it from there: nothing is typed for it. */
export const isCopy = oneOf('copy');

// What a model is asked

/** An object of one of these kinds, each with its own fields, all of them required but the CLI. */
const byKind = (kinds: Record<string, Record<string, Check>>, optionally: readonly string[]): Check => {
  const checks = new Map(Object.entries(kinds).map(([kind, own]) => [kind, fields({ ...own, kind: oneOf(kind) }, ['kind', ...Object.keys(own).filter((key) => !optionally.includes(key))])]));
  return (v) => isPlainObject(v) && checks.get(String(v.kind))?.(v) === true;
};

const cli = { cli: isCli };
const fromSession = { sessionId: isId, profileId: isId, ...cli };
const isAnswer = fields({ question: isText(200), answer: isText(ANSWER_MAX) }, ['question', 'answer']);
const isDescription = isString(DESCRIPTION_MAX);
export const isLearnRequest = byKind(
  {
    session: fromSession,
    skill: fromSession,
    questions: { description: isDescription, ...cli },
    draft: { description: isDescription, answers: arrayOf(isAnswer, 3), ...cli },
    project: { projectId: isId, ...cli },
    tidy: { profileId: isId, ...cli },
    lessons: { projectId: isId, phaseId: isId, profileId: isId, ...cli },
  },
  ['cli'],
);
const places = arrayOf(isCount, 200);
export const isLearnChoice = byKind({ create: { name: isText(AGENT_NAME_MAX), role: isText(AGENT_ROLE_MAX), commands: places, memories: places }, change: { index: isCount } }, []);

// Export and import

export const isImportPath = fields({ kind: oneOf('folder', 'file'), path: isPath }, ['kind', 'path']);
/** A file of the device: its name alone, and no more bytes than a file of the computer may have (the engine counts them). */
const isFileName: Check = (v) => isString(255)(v) && !/[\\/\0]/.test(String(v));
export const isImportText = fields({ name: isFileName, text: isText(MOST_BYTES.subagent) }, ['name', 'text']);
export const isExportScope = oneOf(true, false, 'all');
export const isHash: Check = (v) => typeof v === 'string' && /^[0-9a-f]{64}$/.test(v);

// Reviews, landing, two-agent tries and roles

export const isReview = fields({ sessionId: isId, profileId: isId, cli: isCli, folder: isPath }, ['sessionId', 'profileId']);
const isCommit: Check = (v) => typeof v === 'string' && /^[0-9a-f]{40}$/.test(v);
const landingFields = (commit: Check, folder: Check) => fields({ projectId: isId, folderPath: folder, commit }, ['projectId', 'folderPath', 'commit']);
export const isLanding = landingFields(isCommit, isPath);
/** A check may name no commit yet: the engine then says it needs one. */
export const isLandingAsked = landingFields(
  (v) => v === '' || isCommit(v),
  (v) => v === '' || isPath(v),
);
export const isLandingRules = arrayOf(fields({ pattern: isText(PATTERN_MAX), profileId: isId }, ['pattern', 'profileId']), RULES_MAX);
export const isRole: Check = (v) => typeof v === 'string' && ROLE.test(v);
const isPair: Check = (v) => isList(v) && v.length === 2 && v.every(isId);
export const isDuel = fields({ projectId: isId, title: isText(TITLE_MAX), prompt: isString(PROMPT_MAX), profileIds: isPair, folder: isPath }, ['projectId', 'title', 'prompt', 'profileIds']);
export const isSlot = oneOf(0, 1);

// Trials

const lookFor = (kind: string): Check => fields({ kind: oneOf(kind), text: isString(TRIAL_TEXT_MAX), file: isText(TRIAL_TEXT_MAX) }, ['kind', 'text', 'file']);
const expectations: Record<string, Check> = {
  command: fields({ kind: oneOf('command'), command: isString(TRIAL_TEXT_MAX), minutes: isInt(1, TRIAL_MINUTES_MAX) }, ['kind', 'command']),
  present: lookFor('present'),
  absent: lookFor('absent'),
  review: fields({ kind: oneOf('review'), criteria: isString(TRIAL_TEXT_MAX), reviewerId: isText(200) }, ['kind', 'criteria', 'reviewerId']),
};
const isExpectation: Check = (v) => isPlainObject(v) && typeof v.kind === 'string' && Object.hasOwn(expectations, v.kind) && expectations[v.kind]?.(v) === true;
export const isTrialCase = fields({ id: isId, name: isString(TRIAL_NAME_MAX), request: isString(TRIAL_REQUEST_MAX), projectId: isId, folder: isPath, commit: isString(200), expectations: arrayOf(isExpectation, TRIAL_EXPECTATIONS_MAX) }, ['name', 'request', 'projectId', 'folder', 'commit', 'expectations']);
export const isTrialDraft = fields({ projectId: isId, folder: isPath, head: isString(4096), base: isString(4096), title: isString(4096) }, ['projectId', 'folder', 'head', 'title']);
export const isInstructions = isText(AGENT_INSTRUCTIONS_MAX);

// Branch checks

/** The command as the proof showed it: it runs only when it is one of the plan's. */
export const isCommand = isString(20_000);

// The work with nobody there

const isPercent = isInt(0, 100);
const isClock: Check = (v) => typeof v === 'string' && CLOCK.test(v);
export const isUnattendedSettings = fields({ reserveDay: isPercent, reserveNight: isPercent, nightFrom: isClock, nightTo: isClock, unread: oneOf('start', 'hold'), morningAt: (v) => v === '' || isClock(v) });
export const isHandOver = fields({ projectId: isId, repository: isPath, entryIds: arrayOf(isId, MOST_ITEMS), profileId: isId, startAt: isCount, until: isCount, parallel: isInt(1, MOST_PARALLEL) }, ['projectId', 'entryIds', 'profileId', 'startAt', 'until', 'parallel']);
export const isNightChange = fields({ profileId: isId, startAt: isCount, until: isCount });
export const isUrl = isString(2000);
