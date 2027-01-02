// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An agent profile: a role the user gives a coding agent (instructions, CLI, model, permissions), what of it
// a session keeps, and the checks of what a window or a phone sends about one.
//
// Shared with the phone app and Axiboard Server: no DOM, no Node.

import { isList, isRecord } from './is-record';
import { CLAUDE_EFFORTS, CODEX_APPROVAL_POLICIES, CODEX_EFFORTS, CODEX_SANDBOX_MODES, PERMISSION_MODES } from './session-config';

const AGENT_CLIS = ['claude', 'codex', 'opencode'] as const;
type AgentCli = (typeof AGENT_CLIS)[number];
/** Which parts of Axiboard its sessions may use. Every tool is in one group and in one only. */
const AGENT_TOOL_GROUPS = ['read', 'plan', 'sessions', 'projects', 'devices', 'screen'] as const;
type AgentToolGroup = (typeof AGENT_TOOL_GROUPS)[number];

/** A closed list: never free arguments, commands or variables. An absent key is "as the folder". */
interface AgentPermissions {
  permissionMode?: string | null;
  codexSandbox?: string;
  codexApproval?: string;
  dangerouslySkipPermissions?: boolean;
}
type AgentStatus = 'active' | 'archived';
type AgentHow = 'started' | 'asked' | 'called' | 'scheduled';
/** Where a profile came from. An imported one, or one a session wrote, does not start until the user approves it. */
type AgentOrigin = 'user' | 'template' | 'import' | 'session' | 'catalog';

const AGENT_NAME_MAX = 60;
const AGENT_ROLE_MAX = 200;
const AGENT_INSTRUCTIONS_MAX = 20_000;
/** Names of the app's own icons (src/renderer/ui/icons.ts). */
const AGENT_ICONS = ['sparkle', 'search', 'check', 'pencil', 'terminal', 'note', 'branch', 'list', 'globe', 'memory', 'clock', 'file', 'folder', 'tree', 'merge', 'messages', 'play', 'gear'] as const;
type AgentIcon = (typeof AGENT_ICONS)[number];
/** The colors an agent can have, and the variable of the palette that paints each. */
const AGENT_COLOR_VARS = {
  indigo: '--axc-accent',
  blue: '--axc-plain-4fc3f7',
  cyan: '--axc-plain-8be9fd',
  green: '--axc-plain-3ecf5a',
  yellow: '--axc-plain-f5be3c',
  orange: '--axc-plain-f0a050',
  red: '--axc-plain-e36a78',
  violet: '--axc-plain-9b8cf2',
  purple: '--axc-plain-bd93f9',
  gray: '--axc-plain-9898b0',
} as const;
type AgentColor = keyof typeof AGENT_COLOR_VARS;
const AGENT_COLORS: readonly string[] = Object.keys(AGENT_COLOR_VARS);

const PLAIN_VAR = '--axc-plain-';

/** The colour an agent's colour stands for, off the desktop's palette; null for the theme's accent, or a name not known. */
function agentPlainColor(name: string): string | null {
  const vars: Readonly<Record<string, string>> = AGENT_COLOR_VARS;
  const variable = String(Object.hasOwn(vars, name) ? vars[name] : '');
  return variable.startsWith(PLAIN_VAR) ? `#${variable.slice(PLAIN_VAR.length)}` : null;
}

interface AgentProfile {
  id: string;
  slug: string;
  name: string;
  role: string;
  instructions: string;
  revision: number;
  cli: AgentCli;
  /** '' = the CLI's default, as for the effort. */
  model: string;
  effort: string;
  /** '' = Automatic (the project's, then the shell's); else the id of a Claude account of the computer. */
  claudeConfigDir: string;
  permissions: AgentPermissions;
  /** null = all. */
  toolGroups: AgentToolGroup[] | null;
  /** Other sessions can ask it. */
  callable: boolean;
  /** Its sessions can propose memories and skills. */
  proposes: boolean;
  /** A name of AGENT_ICONS, and one of AGENT_COLORS. */
  icon: string;
  color: string;
  status: AgentStatus;
  sortOrder: number;
  origin: AgentOrigin;
  approved: boolean;
  /** The agent of the catalog it was made from (agent-catalog.ts), or null. */
  catalogId: string | null;
  /** When its first session started, or it first answered another one; null until then. Written once. */
  firstUsedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

type AgentDraft = Partial<Pick<AgentProfile, 'name' | 'role' | 'instructions' | 'cli' | 'model' | 'effort' | 'claudeConfigDir' | 'permissions' | 'toolGroups' | 'callable' | 'proposes' | 'icon' | 'color'>>;

interface AgentFigures {
  memory: number;
  proposals: number;
  skills: number;
  actions: number;
  sessions: number;
  running: number;
  attention: number;
}
/** A profile as the lists show it: without its instructions. */
type AgentProfileRow = Omit<AgentProfile, 'instructions'> & { figures: AgentFigures; scheduled: boolean; /** Its agent of the catalog is not in this app's catalog. */ catalogGone?: boolean };

/** The instructions as they were at one revision. */
interface AgentRevision {
  revision: number;
  instructions: string;
  at: string;
  by: string;
}

/** What a session started with: a resume applies it again. */
interface AgentChoices {
  cli: AgentCli;
  model: string;
  effort: string;
  permissions: AgentPermissions;
}

/** What binds a session to its agent. */
interface AgentSessionLink {
  sessionId: string;
  profileId: string;
  /** Kept, so that a session of a deleted agent still says whose it was. */
  profileName: string;
  revision: number;
  how: AgentHow;
  fromSessionId: string | null;
  projectId: string | null;
  /** null once the agent is deleted. */
  choices: AgentChoices | null;
  /** The parts of Axiboard it may use; null = all. */
  toolLimit: AgentToolGroup[] | null;
  startedAt: string;
}

/** A session of an agent as its page lists it. */
interface AgentSessionRow {
  sessionId: string;
  title: string;
  cli: AgentCli | null;
  model: string;
  revision: number;
  how: AgentHow;
  fromSessionId: string | null;
  projectId: string | null;
  startedAt: string;
  running: boolean;
  attention: boolean;
}

/** The keys a CLI takes a model and an effort by (as MODEL_OPTIONS of the main process). */
const MODEL_KEYS: Record<AgentCli, { model: string; effort: string }> = {
  claude: { model: 'model', effort: 'effort' },
  codex: { model: 'codexModel', effort: 'codexEffort' },
  opencode: { model: 'opencodeModel', effort: 'opencodeEffort' },
};
const PERMISSION_KEYS: Record<AgentCli, readonly (keyof AgentPermissions)[]> = {
  claude: ['permissionMode', 'dangerouslySkipPermissions'],
  codex: ['codexSandbox', 'codexApproval', 'dangerouslySkipPermissions'],
  opencode: ['dangerouslySkipPermissions'],
};

const isCli = (value: unknown): value is AgentCli => AGENT_CLIS.some((cli) => cli === value);
const isToolGroup = (value: unknown): value is AgentToolGroup => AGENT_TOOL_GROUPS.some((group) => group === value);
/** Whether the CLI has that effort; OpenCode's are the model's variants, which only it knows. */
function agentEffortFits(cli: AgentCli, effort: string): boolean {
  if (cli === 'opencode') return true;
  return (cli === 'claude' ? CLAUDE_EFFORTS : CODEX_EFFORTS).some(({ value }) => value === effort);
}

/** A text of one line, trimmed, of `most` characters at most. */
function lineOf(value: unknown, what: string, most: number): string {
  if (typeof value !== 'string') throw new Error(`${what} must be text`);
  // eslint-disable-next-line no-control-regex -- control characters are what is refused
  if (/[\x00-\x1f\x7f]/.test(value)) throw new Error(`${what} must be a single line`); // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- one character tested at a time, with nothing repeated
  const text = value.trim();
  if (text.length > most) throw new Error(`${what} is longer than ${most} characters`);
  return text;
}

function nameOf(value: unknown): string {
  const name = lineOf(value, 'The name', AGENT_NAME_MAX);
  if (!name) throw new Error('The name is empty');
  return name;
}

function instructionsOf(value: unknown): string {
  if (typeof value !== 'string') throw new Error('The instructions must be text');
  const text = value.replace(/\r\n?/g, '\n');
  // eslint-disable-next-line no-control-regex -- control characters are what is refused
  if (/[\x00-\x08\x0b-\x1f\x7f]/.test(text)) throw new Error('The instructions contain unsafe characters');
  if (text.length > AGENT_INSTRUCTIONS_MAX) throw new Error(`The instructions are longer than ${AGENT_INSTRUCTIONS_MAX} characters`);
  return text;
}

function modelOf(value: unknown): string {
  const model = lineOf(value, 'The model', 200);
  // It goes to a command line: a name is never an option.
  if (model.startsWith('-')) throw new Error('Invalid model');
  return model;
}

function cliOf(value: unknown): AgentCli {
  if (!isCli(value)) throw new Error('Invalid CLI');
  return value;
}

function flagOf(value: unknown, what: string): boolean {
  if (typeof value !== 'boolean') throw new Error(`${what} must be on or off`);
  return value;
}

function oneOf(value: unknown, known: readonly string[], what: string): string {
  if (typeof value !== 'string' || !known.includes(value)) throw new Error(`Invalid ${what}`);
  return value;
}

const PERMISSION_VALUES: Record<keyof AgentPermissions, readonly unknown[]> = {
  permissionMode: PERMISSION_MODES.map(({ value }) => value),
  codexSandbox: CODEX_SANDBOX_MODES.map(({ value }) => value),
  codexApproval: CODEX_APPROVAL_POLICIES.map(({ value }) => value),
  dangerouslySkipPermissions: [false, true],
};
const isPermissionKey = (key: string): key is keyof AgentPermissions => Object.hasOwn(PERMISSION_VALUES, key);

function permissionsOf(value: unknown): AgentPermissions {
  if (!isRecord(value) || isList(value)) throw new Error('The permissions must be an object');
  for (const [key, given] of Object.entries(value)) {
    if (!isPermissionKey(key)) throw new Error(`Unsupported permission: ${key}`);
    if (!PERMISSION_VALUES[key].includes(given)) throw new Error(`Invalid permission: ${key}`);
  }
  return { ...value };
}

function toolGroupsOf(value: unknown): AgentToolGroup[] | null {
  if (value === null) return null;
  if (!isList(value) || !value.every(isToolGroup)) throw new Error('Invalid tool groups');
  return AGENT_TOOL_GROUPS.filter((group) => value.includes(group));
}

const READERS: { [Key in keyof Required<AgentDraft>]: (value: unknown) => Required<AgentDraft>[Key] } = {
  name: nameOf,
  role: (value) => lineOf(value, 'The role', AGENT_ROLE_MAX),
  instructions: instructionsOf,
  cli: cliOf,
  model: modelOf,
  effort: (value) => lineOf(value, 'The effort', 60),
  claudeConfigDir: (value) => lineOf(value, 'The Claude account', 1024),
  permissions: permissionsOf,
  toolGroups: toolGroupsOf,
  callable: (value) => flagOf(value, 'Callable'),
  proposes: (value) => flagOf(value, 'Proposes'),
  icon: (value) => oneOf(value, AGENT_ICONS, 'icon'),
  color: (value) => oneOf(value, AGENT_COLORS, 'color'),
};
const isDraftKey = (key: string): key is keyof AgentDraft => Object.hasOwn(READERS, key);

/** What a window or a phone sent about a profile, checked and cleaned. Throws on a key or a value it does not know. */
function readAgentDraft(value: unknown): AgentDraft {
  if (!isRecord(value) || isList(value)) throw new Error('The agent settings must be an object');
  const read: [string, unknown][] = [];
  for (const [key, given] of Object.entries(value)) {
    if (!isDraftKey(key)) throw new Error(`Unsupported agent setting: ${key}`);
    if (given !== undefined) read.push([key, READERS[key](given)]);
  }
  const draft: AgentDraft = Object.fromEntries(read);
  if (draft.cli && draft.effort && !agentEffortFits(draft.cli, draft.effort)) throw new Error('Invalid effort');
  return draft;
}

/**
 * The agent's permissions on `cli`. The bypass is one key for every CLI: asked of the agent's own, it does not go to
 * another one unasked. A `false` restricts, and holds everywhere.
 */
function permissionsOn(profile: Pick<AgentProfile, 'cli' | 'permissions'>, cli: AgentCli): AgentPermissions {
  const { dangerouslySkipPermissions, ...others } = profile.permissions;
  return profile.cli !== cli && dangerouslySkipPermissions ? others : profile.permissions;
}

/** The profile's options for a session of `cli`, over the folder's. Its model and effort are of its own CLI alone. */
function agentLaunchOptions(profile: Pick<AgentProfile, 'cli' | 'model' | 'effort' | 'permissions'>, cli: AgentCli): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (profile.cli === cli) {
    const keys = MODEL_KEYS[cli];
    if (profile.model) out[keys.model] = profile.model;
    if (profile.effort) out[keys.effort] = profile.effort;
  }
  const permissions = permissionsOn(profile, cli);
  for (const key of PERMISSION_KEYS[cli]) {
    if (permissions[key] !== undefined) out[key] = permissions[key];
  }
  return out;
}

/** From the strictest to the loosest, and the CLI's default among them. */
const STRICTNESS: Record<keyof AgentPermissions, { order: readonly unknown[]; usual: unknown }> = {
  permissionMode: { order: ['plan', 'dontAsk', 'default', null, 'acceptEdits', 'auto', 'bypassPermissions'], usual: null },
  codexSandbox: { order: ['read-only', '', 'workspace-write', 'danger-full-access'], usual: '' },
  codexApproval: { order: ['on-request', '', 'never'], usual: '' },
  dangerouslySkipPermissions: { order: [false, true], usual: false },
};

/** How loose a value is. An absent one is the folder's: just looser than the CLI's default, stricter than anything looser. */
function looseness(key: keyof AgentPermissions, value: unknown): number {
  const { order, usual } = STRICTNESS[key];
  if (value === undefined) return order.indexOf(usual) + 0.5;
  const at = order.indexOf(value);
  return at < 0 ? order.length : at;
}

/** Key by key, the stricter of two sets of permissions: a resume never gets more than the session had. */
function strictest(a: AgentPermissions, b: AgentPermissions): AgentPermissions {
  const picked: [string, unknown][] = [];
  for (const key of Object.keys(STRICTNESS).filter(isPermissionKey)) {
    const value = looseness(key, a[key]) <= looseness(key, b[key]) ? a[key] : b[key];
    if (value !== undefined) picked.push([key, value]);
  }
  return Object.fromEntries(picked);
}

/** The name in kebab-case ASCII, never empty, and none of `taken` (`-2`, `-3`). */
function slugOf(name: string, taken: readonly string[] = []): string {
  const base =
    name
      .normalize('NFKD')
      .replace(/\p{M}/gu, '')
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter(Boolean)
      .join('-')
      .slice(0, AGENT_NAME_MAX)
      .replace(/-$/, '') || 'agent';
  const used = new Set(taken);
  let slug = base;
  let next = 1;
  while (used.has(slug)) {
    next += 1;
    slug = `${base}-${next}`;
  }
  return slug;
}

export type { AgentCli, AgentToolGroup, AgentPermissions, AgentStatus, AgentHow, AgentOrigin, AgentIcon, AgentColor, AgentProfile, AgentDraft, AgentFigures, AgentProfileRow, AgentRevision, AgentChoices, AgentSessionLink, AgentSessionRow };

export { AGENT_CLIS, AGENT_TOOL_GROUPS, AGENT_NAME_MAX, AGENT_ROLE_MAX, AGENT_INSTRUCTIONS_MAX, AGENT_ICONS, AGENT_COLORS, AGENT_COLOR_VARS, agentPlainColor, agentEffortFits, readAgentDraft, agentLaunchOptions, permissionsOn, strictest, slugOf };
