// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How each CLI is paid for in a project: by a plan, or by use with a key. It says which of the two and nothing else: a key
// is looked for, and no part of one, not even its length, leaves this file, in an answer, an error or the log.
// The names a project's local.sh files set are told apart too, where the caller has them (agents/billing.ts).
//
// Claude Code uses the first credential it finds, in this order: a cloud provider, ANTHROPIC_AUTH_TOKEN,
// ANTHROPIC_API_KEY, apiKeyHelper, then the token of a plan and the login, which is that of a plan or, from the Claude
// Console, a key paid by use. They are looked for in the environment the app starts sessions with, and in the settings of
// the user and of the project. What only the shell knows is not seen: the project's local.sh, a profile. The login is read
// where the CLI says whose it is, never in the system's keychain, which could ask the user for permission: a Console key
// that is there cannot be told from a plan.
import fs from 'node:fs';
import path from 'node:path';
import type { Billing } from '../../../shared/src/overview/cost';
import { codeOf, fieldsOf, isList } from '../../common/unknown-values';
import type { OverviewProject } from './reading';

export type BilledCli = 'claude' | 'codex' | 'opencode';

/** `shellSets` are the names, and no value, of the variables the project's local.sh files set, when the caller read them. */
export type BillingOf = (cli: BilledCli, project: Pick<OverviewProject, 'id' | 'root'>, shellSets?: ReadonlySet<string>) => Promise<Billing>;

export interface BillingDeps {
  /** The environment the app starts sessions with (pty-env.ts). */
  env: Readonly<Record<string, string | undefined>>;
  /** The Claude account the project's sessions use. */
  accountOf: (project: Pick<OverviewProject, 'id' | 'root'>) => string;
  /** The files of an account (claude-accounts.ts). */
  accounts: { configFile: (account: string) => string; settingsFile: (account: string) => string };
  /** codex-auth.ts getAuthMode */
  codexAuthMode: () => 'chatgpt' | 'apikey' | null;
}

type Fields = Record<string, unknown>;

/** A file of JSON, empty when it is not there. One that cannot be read throws: it may hold what decides. */
async function readJson(file: string): Promise<Fields> {
  try {
    return fieldsOf(JSON.parse(await fs.promises.readFile(file, 'utf8')));
  } catch (error) {
    if (codeOf(error) === 'ENOENT') return {};
    throw error;
  }
}

const CLOUDS = ['CLAUDE_CODE_USE_BEDROCK', 'CLAUDE_CODE_USE_VERTEX', 'CLAUDE_CODE_USE_FOUNDRY'];
const SWITCHED_OFF = new Set(['', '0', 'false', 'no', 'off']);

/** A value of the settings may be written as a number or a boolean too. */
const textOf = (value: unknown): string => (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' ? `${value}`.trim() : '');
const isSet = (value: unknown): boolean => textOf(value) !== '';
const isOn = (value: unknown): boolean => !SWITCHED_OFF.has(textOf(value).toLowerCase());

/** How Claude Code writes down which key the user said yes to: by its last characters. */
const APPROVED_CHARS = 20;

function isApproved(key: unknown, config: Fields): boolean {
  const { approved } = fieldsOf(config.customApiKeyResponses);
  return isList(approved) && approved.includes(textOf(key).slice(-APPROVED_CHARS));
}

/** What pays when no key and no cloud does: a plan, or the Claude Console, whose login leaves its key here, beside the account or alone. */
function loginBilling(config: Fields, vars: Fields): Billing {
  if (isSet(vars.CLAUDE_CODE_OAUTH_TOKEN)) return 'plan';
  if (isSet(config.primaryApiKey)) return 'api';
  return config.oauthAccount ? 'plan' : 'unknown';
}

/**
 * What a variable that only the shell sets makes of the billing, when it can change it: its value is not read, so a key that
 * the CLI would ask about before using it in the place of a login, or a cloud switch that may be off, is not known.
 */
function shellBilling(shellSets: ReadonlySet<string>, config: Fields): Billing | null {
  if (shellSets.has('ANTHROPIC_AUTH_TOKEN')) return 'api';
  if (shellSets.has('ANTHROPIC_API_KEY')) return config.oauthAccount ? 'unknown' : 'api';
  return CLOUDS.some((name) => shellSets.has(name)) ? 'unknown' : null;
}

async function claudeBilling({ env, accounts }: BillingDeps, account: string, { root, shellSets }: { root: string; shellSets: ReadonlySet<string> }): Promise<Billing> {
  const files = [accounts.settingsFile(account), path.join(root, '.claude', 'settings.json'), path.join(root, '.claude', 'settings.local.json')];
  const [config = {}, ...settings] = await Promise.all([accounts.configFile(account), ...files].map(readJson));
  // The settings of the project come over the user's, and both over the environment.
  const vars = settings.reduce<Fields>((all, one) => ({ ...all, ...fieldsOf(one.env) }), { ...env });
  if (CLOUDS.some((name) => isOn(vars[name])) || isSet(vars.ANTHROPIC_AUTH_TOKEN)) return 'api';
  // The CLI asks before it uses a key in the place of a login: without a yes that is known, it is the login that pays.
  if (isSet(vars.ANTHROPIC_API_KEY) && (!config.oauthAccount || isApproved(vars.ANTHROPIC_API_KEY, config))) return 'api';
  if (settings.some((one) => isSet(one.apiKeyHelper))) return 'api';
  return shellBilling(shellSets, config) ?? loginBilling(config, vars);
}

const CODEX: Readonly<Record<'chatgpt' | 'apikey', Billing>> = { chatgpt: 'plan', apikey: 'api' };

function codexBilling({ codexAuthMode }: BillingDeps): Billing {
  const mode = codexAuthMode();
  return mode ? CODEX[mode] : 'unknown';
}

const BILLED: ReadonlySet<string> = new Set<BilledCli>(['claude', 'codex', 'opencode']);
const isBilled = (cli: string): cli is BilledCli => BILLED.has(cli);

/** What some CLIs cost, with how each of them is paid for in a project; not known for a CLI that is not one of these. */
export async function withBilling<T extends { cli: string }>(costs: readonly T[], billingOf: (cli: BilledCli) => Promise<Billing>): Promise<(T & { billing: Billing })[]> {
  const asked = new Map<string, Promise<Billing>>();
  const billing = (cli: string): Promise<Billing> => {
    const answer = asked.get(cli) ?? (isBilled(cli) ? billingOf(cli) : Promise.resolve('unknown'));
    asked.set(cli, answer);
    return answer;
  };
  return Promise.all(costs.map(async (cost) => ({ ...cost, billing: await billing(cost.cli) })));
}

export function createBilling(deps: BillingDeps): BillingOf {
  return async (cli, project, shellSets = new Set<string>()) => {
    if (cli === 'opencode') return 'own';
    if (cli === 'codex') return codexBilling(deps);
    try {
      return await claudeBilling(deps, deps.accountOf(project), { root: project.root, shellSets });
    } catch {
      // An error could quote what is in the file: it is not told, and how it is paid is not known.
      return 'unknown';
    }
  };
}
