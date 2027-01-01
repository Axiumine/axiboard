// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is checked before a session of an agent starts: the agent itself, the folder, the CLI, the account it would run
// on, what is left of its usage, and how it is paid. A `stop` problem means the session must not start, a `warn` one that
// it may, and every text says where it is set right. A window asks for the whole list (checkAgentStart); a launch that has
// no window (another session, a scheduled task, the phone) asks `refusal`. Only an agent's start is ever checked.

import type { AgentCli, AgentProfile } from '../../../shared/src/agent-profile';
import { AGENT_CLIS, agentEffortFits } from '../../../shared/src/agent-profile';
import type { AgentPreflight, AgentStartRequest } from '../../common/ipc/agents-api';
import type { AgentPresence } from '../installation/agents';
import type { ReadUsage, UsageReading } from '../launch-quota';
import { agentChannel } from './agent-channel';
import { quotaReserve } from './quota-reserve';
import type { AgentBillingAnswer, AgentBillingOf } from './billing';

/** What the folder a session starts in brings to it. */
export interface PreflightFolder {
  /** The Claude account chosen for the project, if any. */
  projectAccount: string | null;
  /** The local.sh files its shell would source. */
  envFiles: readonly string[];
  /** A command is run before the CLI, which may be what makes it found. */
  hasPreLaunch: boolean;
  /** The path of the shell it would start in. */
  shell: string;
}

export interface PreflightDeps {
  profile: (id: string) => AgentProfile | null;
  isCliEnabled: (cli: string) => boolean;
  presence: (cli: AgentCli, projectPath: string) => Promise<AgentPresence>;
  folderExists: (folder: string) => boolean;
  /** For a path of '' there is no folder: what a session of no project would have. */
  folder: (projectId: string | null, projectPath: string) => Promise<PreflightFolder>;
  accounts: { has: (id: string) => boolean; label: (id: string) => string; signedIn: (id: string) => boolean; lastUsedIn: (folder: string) => string };
  billing: AgentBillingOf;
  usage: ReadUsage;
  codexAuthMode: () => 'chatgpt' | 'apikey' | null;
  /** The efforts Codex lists for a model; null when it does not list it. */
  codexEfforts: (model: string) => readonly string[] | null;
  /** The user's home, where a session of no folder is looked at. */
  home: string;
}

/** What main knows of a start and a window does not send. */
interface PreflightRequest extends AgentStartRequest {
  /** Another session asks for it: it does not use the agent's account. */
  bySession?: boolean;
}

export interface AgentStartCheck {
  check: (request: PreflightRequest) => Promise<AgentPreflight>;
  /** Why the start must not happen, for a launch with nobody to ask; null when it may. */
  refusal: (request: PreflightRequest) => Promise<string | null>;
  /** Why a session of a CLI, an agent's or not, cannot start in a folder: its shell does not find it. Else null. */
  missingCli: (cli: string, projectId: string | null, projectPath: string) => Promise<string | null>;
}

type Problem = AgentPreflight['problems'][number];

const stop = (code: string, text: string): Problem => ({ level: 'stop', code, text });
const warn = (code: string, text: string): Problem => ({ level: 'warn', code, text });

const NAMES: Readonly<Record<AgentCli, string>> = { claude: 'Claude Code', codex: 'Codex', opencode: 'OpenCode' };
const CLI_PAGE = 'Settings › CLIs';

/** How long the usage may take to be read: a window waits for it, a launch with nobody there hardly does. */
const ASKED_QUOTA_MS = 5000;
const LAUNCH_QUOTA_MS = 1500;
const FULL = 100;

/** The agent, the CLI it runs on here, and the start that is asked. */
interface Start {
  profile: AgentProfile;
  cli: AgentCli;
  request: PreflightRequest;
}

/** Claude's account for the start, and who chose it. */
interface Account {
  id: string;
  from: 'chosen' | 'project' | 'agent' | 'shell';
}

/** The order of a launch (open-terminal-plan.ts): this session's, the project's, the agent's, else what the shell has. */
function accountOf(deps: PreflightDeps, { profile, request }: Start, folder: PreflightFolder): Account {
  if (request.claudeConfigDir) return { id: request.claudeConfigDir, from: 'chosen' };
  if (folder.projectAccount) return { id: folder.projectAccount, from: 'project' };
  if (profile.claudeConfigDir && !request.bySession) return { id: profile.claudeConfigDir, from: 'agent' };
  return { id: deps.accounts.lastUsedIn(request.projectPath || deps.home), from: 'shell' };
}

// What the shell has is not the app's to refuse: only an account somebody chose.
const GONE: Readonly<Record<Exclude<Account['from'], 'shell'>, { code: string; where: string }>> = {
  chosen: { code: 'chosen-account-gone', where: 'Choose another account.' },
  project: { code: 'project-account-gone', where: 'Choose another one in the menu of the project, Claude account…' },
  agent: { code: 'account-gone', where: "Choose another one in the agent's Settings." },
};

function agentProblems({ profile, request }: Start): Problem[] {
  const problems: Problem[] = [];
  if (profile.status === 'archived') problems.push(stop('agent-archived', `${profile.name} is archived. Restore it from its page in Agents.`));
  if (!profile.approved) problems.push(stop('agent-not-approved', `${profile.name} is not approved yet. Read it and approve it on its page in Agents.`));
  // Over its limit of the week: what a session asks for stops, what the user starts is told (agents/agent-usage.ts).
  const over = quotaReserve.agentHeld(profile.id);
  if (over) problems.push((request.bySession ? stop : warn)('weekly-limit', over));
  return problems;
}

function effortProblems(deps: PreflightDeps, { profile, cli }: Start): Problem[] {
  const { effort, model } = profile;
  if (cli !== profile.cli || !effort) return [];
  if (!agentEffortFits(cli, effort)) return [stop('effort-invalid', `${NAMES[cli]} has no effort "${effort}". Choose another one in the agent's Settings.`)];
  const listed = cli === 'codex' && model ? deps.codexEfforts(model) : null;
  if (!listed?.length || listed.includes(effort)) return [];
  return [warn('effort-not-listed', `Codex does not list the effort "${effort}" for ${model}. You can change it in the agent's Settings.`)];
}

async function presenceProblems(deps: PreflightDeps, { cli, request }: Pick<Start, 'cli'> & { request: Pick<PreflightRequest, 'projectPath'> }, folder: PreflightFolder): Promise<Problem[]> {
  const presence = await deps.presence(cli, request.projectPath);
  const name = NAMES[cli];
  if (presence === 'broken') return [warn('cli-broken', `Your shell finds ${name}, but it does not start. Check it in Settings › Application › Installation.`)];
  if (presence !== 'missing') return [];
  // What the folder runs before the CLI may be what puts it in the PATH, and that is not run for the check.
  if (folder.hasPreLaunch || folder.envFiles.length) return [warn('cli-not-seen', `${name} was not found in your shell. The commands of this folder may add it; check Settings › Application › Installation if the session does not start.`)];
  return [stop('cli-missing', `${name} is not installed, or your shell does not find it. See Settings › Application › Installation, or turn it off in ${CLI_PAGE}.`)];
}

function loginProblems(deps: PreflightDeps, { cli }: Start, { account, billing }: { account: Account | null; billing: AgentBillingAnswer }): Problem[] {
  if (cli === 'codex' && deps.codexAuthMode() === null) return [warn('login-not-seen', 'No Codex login is seen. If you have not signed in, run "codex login" in a terminal.')];
  if (!account || billing.billing !== 'unknown' || billing.hasKey || deps.accounts.signedIn(account.id)) return [];
  return [warn('login-not-seen', `No Claude login is seen in ${deps.accounts.label(account.id)}. If you have not signed in, run "claude" in a terminal and sign in.`)];
}

function keyProblems({ hasKey, billing }: AgentBillingAnswer): Problem[] {
  if (!hasKey || billing === 'subscription') return [];
  const pays = billing === 'usage' ? 'Claude Code bills this session by use' : 'Claude Code may bill this session by use';
  return [warn('api-key-in-shell', `ANTHROPIC_API_KEY is set for the shell of this folder: ${pays}. Remove it from local.sh to use your subscription.`)];
}

/** The reading, or null when it does not come in time. */
async function within(reading: Promise<UsageReading>, ms: number): Promise<UsageReading | null> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), ms);
  });
  try {
    return await Promise.race([reading.catch(() => null), late]);
  } finally {
    clearTimeout(timer);
  }
}

/** The window of a reading that is used up, in words; null when none is. */
function usedUp({ sessionPercent, weekPercent, resetsAt }: UsageReading): string | null {
  if (weekPercent !== null && weekPercent >= FULL) return 'The weekly limit';
  if (sessionPercent === null || sessionPercent < FULL) return null;
  return resetsAt ? `The 5-hour limit (it resets at ${resetsAt})` : 'The 5-hour limit';
}

interface QuotaQuestion {
  account: Account | null;
  billing: AgentBillingAnswer['billing'];
  waitMs: number;
}

async function quotaProblems(deps: PreflightDeps, { cli, request }: Start, { account, billing, waitMs }: QuotaQuestion): Promise<Problem[]> {
  // A key paid by use has no window to fill, and OpenCode has none to read.
  if (billing === 'usage' || cli === 'opencode') return [];
  const reading = await within(deps.usage(cli, request.projectId, account?.id), waitMs);
  const full = reading && usedUp(reading);
  if (!full) return [];
  const whose = account ? `the Claude account ${deps.accounts.label(account.id)}` : 'your Codex login';
  const other = account ? ", choose another account in the agent's Settings" : '';
  return [stop('quota-full', `${full} of ${whose} is used up. Wait for it${other}, or run the agent on another CLI.`)];
}

function instructionProblems({ cli, request }: Start, { shell }: PreflightFolder): Problem[] {
  if (agentChannel(cli, shell, true) === 'instructions') return [];
  const writes = cli === 'opencode' && request.readOnly ? ' It cannot be started read-only either.' : '';
  return [warn('instructions-fallback', `With this shell, ${NAMES[cli]} gets the agent's instructions as a file named in the first message.${writes} A POSIX shell, on macOS or Linux, gives them as instructions: see ${CLI_PAGE}.`)];
}

function notesOf({ profile, cli }: Start, account: Account | null): string[] {
  const notes: string[] = [];
  if (cli !== profile.cli && (profile.model || profile.effort)) notes.push(`The agent's model and effort are for ${NAMES[profile.cli]}: this session uses the ones of ${NAMES[cli]}.`);
  if (account?.from === 'project' && profile.claudeConfigDir && profile.claudeConfigDir !== account.id) notes.push("The project's Claude account is used, not the agent's.");
  if (cli === 'opencode') notes.push('Whether OpenCode is signed in cannot be seen from here.');
  return notes;
}

const answer = (start: Pick<Start, 'cli'>, problems: Problem[], more: Partial<AgentPreflight> = {}): AgentPreflight => ({
  ok: !problems.some((problem) => problem.level === 'stop'),
  cli: start.cli,
  account: null,
  billing: 'unknown',
  problems,
  notes: [],
  ...more,
});

/** Everything that depends on the folder and on the CLI, once the CLI is on. */
async function cliProblems(deps: PreflightDeps, start: Start, waitMs: number): Promise<AgentPreflight> {
  const { cli, request } = start;
  const folder = await deps.folder(request.projectId, request.projectPath);
  const account = cli === 'claude' ? accountOf(deps, start, folder) : null;
  const before = [...agentProblems(start), ...effortProblems(deps, start)];
  if (account && account.from !== 'shell' && !deps.accounts.has(account.id)) {
    const { code, where } = GONE[account.from];
    return answer(start, [...before, stop(code, `The Claude folder ${account.id} is not known or no longer exists. ${where}`)]);
  }
  const billing = await deps.billing({ cli, account: account?.id ?? '', root: request.projectPath || deps.home, envFiles: folder.envFiles });
  const [presence, quota] = await Promise.all([presenceProblems(deps, start, folder), quotaProblems(deps, start, { account, billing: billing.billing, waitMs })]);
  const problems = [...before, ...presence, ...loginProblems(deps, start, { account, billing }), ...keyProblems(billing), ...quota, ...instructionProblems(start, folder)];
  return answer(start, problems, { account: account && deps.accounts.label(account.id), billing: billing.billing, notes: notesOf(start, account) });
}

async function checked(deps: PreflightDeps, request: PreflightRequest, waitMs: number): Promise<AgentPreflight> {
  const profile = deps.profile(request.profileId);
  if (!profile) return answer({ cli: request.cli ?? 'claude' }, [stop('agent-missing', 'This agent no longer exists. Choose another one in Agents.')]);
  const start: Start = { profile, cli: request.cli ?? profile.cli, request };
  if (request.projectPath && !deps.folderExists(request.projectPath)) {
    return answer(start, [...agentProblems(start), stop('folder-missing', `The folder ${request.projectPath} no longer exists. Choose the project's folder again in the project.`)]);
  }
  if (!deps.isCliEnabled(start.cli)) {
    return answer(start, [...agentProblems(start), stop('cli-off', `${NAMES[start.cli]} is turned off. Turn it on in ${CLI_PAGE}, or give the agent another CLI.`)]);
  }
  return cliProblems(deps, start, waitMs);
}

async function missingCli(deps: PreflightDeps, cli: string, projectId: string | null, projectPath: string): Promise<string | null> {
  const known = AGENT_CLIS.find((one) => one === cli);
  if (!known) return null;
  const folder = await deps.folder(projectId, projectPath);
  const [problem] = await presenceProblems(deps, { cli: known, request: { projectPath } }, folder);
  return problem?.level === 'stop' ? problem.text : null;
}

export function createAgentStartCheck(deps: PreflightDeps): AgentStartCheck {
  return {
    missingCli: (cli, projectId, projectPath) => missingCli(deps, cli, projectId, projectPath),
    check: (request) => checked(deps, request, ASKED_QUOTA_MS),
    async refusal(request) {
      const { problems } = await checked(deps, request, LAUNCH_QUOTA_MS);
      const stops = problems.filter((problem) => problem.level === 'stop').map((problem) => problem.text);
      return stops.length ? stops.join(' ') : null;
    },
  };
}
