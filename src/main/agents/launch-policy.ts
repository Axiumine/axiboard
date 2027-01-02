// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Who an agent's session is started by, and the options it starts with. In this order, the strongest first: what the user
// chose in the dialog, what the agent says, what the folder says.
//
// The agent's permissions hold as they are only for a start of the user's, or of a task the user wrote; any other start
// takes the ones stricter than the folder's. A conversation that goes on keeps what it started with, and its permissions
// can only be stricter. Nothing here reads or writes anything.

import { agentEffortFits, permissionsOn, readAgentDraft, strictest, type AgentChoices, type AgentCli, type AgentPermissions, type AgentProfile, type AgentToolGroup } from '../../../shared/src/agent-profile';
import { fieldsOf } from '../../common/unknown-values';
import { normalizeOverrides } from '../../../shared/src/session-config';
import { MODEL_OPTIONS } from '../start-choice';

type Options = Readonly<Record<string, unknown>>;

const PERMISSION_KEYS: Record<AgentCli, readonly (keyof AgentPermissions)[]> = {
  claude: ['permissionMode', 'dangerouslySkipPermissions'],
  codex: ['codexSandbox', 'codexApproval', 'dangerouslySkipPermissions'],
  opencode: ['dangerouslySkipPermissions'],
};

/** A read-only start, as the permissions of every CLI say it: kept with the session, so that a resume is read-only too. */
const READ_ONLY: AgentPermissions = { permissionMode: 'plan', codexSandbox: 'read-only', dangerouslySkipPermissions: false };

/** What a bypass of the folder's comes to, whatever the modes saved beside it say. */
const BYPASSED: AgentPermissions = { permissionMode: 'bypassPermissions', codexSandbox: 'danger-full-access', codexApproval: 'never' };

export const isReadOnly = ({ permissionMode, codexSandbox }: AgentPermissions): boolean => permissionMode === READ_ONLY.permissionMode && codexSandbox === READ_ONLY.codexSandbox;

/** What was saved with a scheduled task that runs as an agent (schedules.agentApproval). */
export interface ScheduleApproval {
  by: 'user' | 'session';
  permissions: AgentPermissions;
  toolLimit: AgentToolGroup[] | null;
}

const isStored = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** The stored approval of a task, checked as a draft is; null when there is none, or it cannot be read. */
export function readApproval(text: string | null): ScheduleApproval | null {
  if (!text) return null;
  try {
    const stored: unknown = JSON.parse(text);
    if (!isStored(stored) || (stored.by !== 'user' && stored.by !== 'session')) return null;
    const { permissions = {}, toolGroups = null } = readAgentDraft({ permissions: stored.permissions ?? {}, toolGroups: stored.toolLimit ?? null });
    return { by: stored.by, permissions, toolLimit: toolGroups };
  } catch {
    return null;
  }
}

export interface Starter {
  /** The user starts it, or a task the user wrote: the agent's permissions and account hold. */
  trusted: boolean;
  /** The permissions approved with a task; null when a person starts it. */
  approved: AgentPermissions | null;
  /** The session that asks for it; null for the user, a task or an app outside Axiboard. */
  from: string | null;
  isSession: boolean;
  isScheduled: boolean;
  /** The parts of Axiboard the task may give it; null for all. */
  limit: AgentToolGroup[] | null;
}

function launcherOf(options: Options): string | null {
  const { launchedBy } = fieldsOf(options.launch);
  return typeof launchedBy === 'string' && launchedBy ? launchedBy : null;
}

/** An app outside Axiboard is not a session: `client:<id>`. */
const sessionNamed = (launchedBy: string | null): string | null => (launchedBy?.startsWith('client:') ? null : launchedBy);

/**
 * `launch` is set by the main process alone: another session, or an app outside Axiboard, asks. A squad's lead has no
 * one who launched it: the user did. A task without an approval of the user's counts as a session's.
 */
export function starterOf(options: Options, approval: ScheduleApproval | null): Starter {
  const launchedBy = launcherOf(options);
  const isScheduled = typeof options.scheduleId === 'string' && options.scheduleId !== '';
  const tasks = isScheduled && approval?.by === 'user' ? approval.permissions : null;
  return {
    trusted: !launchedBy && (!isScheduled || tasks !== null),
    approved: tasks,
    from: sessionNamed(launchedBy),
    isSession: !!launchedBy,
    isScheduled,
    limit: approval?.toolLimit ?? null,
  };
}

export interface PolicyInput {
  options: Options;
  cli: AgentCli;
  /** null: the agent is gone or archived, and only what was saved with the session holds. */
  profile: Pick<AgentProfile, 'cli' | 'model' | 'effort' | 'permissions'> | null;
  /** What the conversation began with; null for a new one. */
  saved: AgentChoices | null;
  starter: Starter;
}

export interface Policy {
  options: Record<string, unknown>;
  /** What is saved with a new conversation. */
  choices: AgentChoices;
  readOnly: boolean;
}

function modelAndEffort({ cli, profile, saved }: PolicyInput): Record<string, string> {
  const from = saved ?? profile;
  if (from?.cli !== cli) return {};
  const keys = MODEL_OPTIONS[cli];
  return { ...(from.model && { [keys.model]: from.model }), ...(from.effort && { [keys.effort]: from.effort }) };
}

/** What the agent may put over the folder's permissions. */
function agentPermissions({ cli, profile, saved, starter }: PolicyInput): AgentPermissions {
  // A conversation that goes on has what it started with: the agent as it is today only restricts it.
  if (saved) return profile ? strictest(saved.permissions, profile.permissions) : saved.permissions;
  const today = profile ? permissionsOn(profile, cli) : {};
  // For one who is not trusted, permissionPatch takes only what is stricter than the folder's.
  if (!starter.trusted) return today;
  return starter.approved ? strictest(starter.approved, today) : today;
}

/** Whether a value asks less of the user than the folder does: then it is not one a session may put. */
function isStricter(key: keyof AgentPermissions, value: unknown, folder: unknown): boolean {
  return strictest({ [key]: folder }, { [key]: value })[key] !== folder;
}

/** The permissions a phone or Axiboard Server showed the user in its form (remote-launch.ts). */
function shownInForm({ agentShown }: Options): ReadonlySet<unknown> {
  return new Set(Array.isArray(agentShown) ? agentShown : []);
}

/**
 * The permissions that go over the folder's options. A session's start takes only the ones that restrict, and so does one
 * a client's form showed: what the user read there is not widened.
 */
function permissionPatch(input: PolicyInput): Record<string, unknown> {
  const { options, cli, starter } = input;
  const agreed: Record<string, unknown> = { ...agentPermissions(input) };
  const patch: Record<string, unknown> = {};
  const shown = shownInForm(options);
  const folder: Options = options.dangerouslySkipPermissions ? { ...options, ...BYPASSED } : options;
  for (const key of PERMISSION_KEYS[cli]) {
    const onlyRestricts = !starter.trusted || shown.has(key);
    if (agreed[key] === undefined || (onlyRestricts && !isStricter(key, agreed[key], folder[key]))) continue;
    patch[key] = agreed[key];
  }
  // A bypass of the folder's would cancel the mode the agent asks for.
  if (Object.keys(patch).length && patch.dangerouslySkipPermissions === undefined && options.dangerouslySkipPermissions) patch.dangerouslySkipPermissions = false;
  return patch;
}

/** What the user changed in the dialog. A session gives no permissions and no account this way. */
function chosenByHand({ options, cli, starter }: PolicyInput): Record<string, unknown> {
  const chosen = normalizeOverrides(cli, options.agentOverrides ?? {});
  if (starter.trusted) return chosen;
  const refused = new Set<string>(['claudeConfigDir', 'customArgs', 'preLaunchCmd', 'allowedTools', 'addDirs', ...PERMISSION_KEYS[cli]]);
  return Object.fromEntries(Object.entries(chosen).filter(([key]) => !refused.has(key)));
}

/** A value as the checks of a draft take it, or '' for one a stored link could not hold. */
function savable(cli: AgentCli, key: 'model' | 'effort', value: unknown): string {
  if (typeof value !== 'string' || (key === 'effort' && !agentEffortFits(cli, value))) return '';
  try {
    return String(readAgentDraft({ [key]: value })[key]);
  } catch {
    return '';
  }
}

function choicesOf(cli: AgentCli, options: Options, given: Options): AgentChoices {
  const keys = MODEL_OPTIONS[cli];
  const kept = Object.entries(given).filter(([key]) => PERMISSION_KEYS[cli].some((one) => one === key));
  const { permissions = {} } = readAgentDraft({ permissions: Object.fromEntries(kept) });
  return { cli, model: savable(cli, 'model', options[keys.model]), effort: savable(cli, 'effort', options[keys.effort]), permissions };
}

export function agentPolicy(input: PolicyInput): Policy {
  const patch = permissionPatch(input);
  const byHand = chosenByHand(input);
  const readOnly = input.options.agentReadOnly === true || isReadOnly(input.saved?.permissions ?? {});
  const restricted: Record<string, unknown> = readOnly ? { ...READ_ONLY } : {};
  const options = { ...input.options, ...modelAndEffort(input), ...patch, ...byHand, ...restricted };
  const given = { ...patch, ...byHand, ...restricted };
  const choices = choicesOf(input.cli, options, given);
  // Read-only is told by both of its keys, whatever the CLI.
  if (readOnly) choices.permissions = { ...choices.permissions, ...READ_ONLY };
  return { options, choices, readOnly };
}
