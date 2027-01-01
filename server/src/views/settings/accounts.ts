// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Settings › Claude Code, as the desktop's: the Claude accounts, a folder each, added here or forgotten. What each does
// is what Stats does with them (views/usage/accounts.ts).
import type { ClaudeAccount } from '@axiboard/shared/remote/dto';
import type { SaveNote } from '@axiboard/shared/settings-fields';
import type { ComputerEvent, Link } from '../../link/link';
import { attempt } from '../../ui/attempt';
import type { Choice } from '../../ui/contract';
import { plainText } from '../../ui/plain-text';
import { VIEW_IDS } from '../links';
import { addAccount, forgetOne } from '../usage/accounts';
import type { PressDeps, SettingRow } from './rows';

/** Only the computer hears that an account came or went. */
export const ACCOUNT_EVENTS: readonly ComputerEvent[] = ['claude-accounts-changed'];

const ABOUT = 'Claude Code keeps one account in each folder (CLAUDE_CONFIG_DIR). Axiboard shows the conversations, the usage and the stats of them all. Choose one in a project’s menu, or when a session starts.';

/** null when the engine knows no accounts. */
export async function readAccounts(link: Link): Promise<readonly ClaudeAccount[] | null> {
  if (!link.has('get-claude-accounts')) return null;
  const { accounts } = await link.request('get-claude-accounts');
  return accounts;
}

/** What can be done with an account: the default one is never forgotten. */
function choicesOf({ id, signedIn }: ClaudeAccount): Choice[] {
  const signIn = signedIn ? [] : [{ id: 'sign-in', title: 'Sign in', detail: 'In a session of its own' }];
  const forget = id === 'default' ? [] : [{ id: 'forget', title: 'Forget', detail: 'Stop using this folder; its files stay' }];
  return [...signIn, ...forget, { id: 'copy', title: 'Copy the folder' }];
}

async function pressAccount(account: ClaudeAccount, { link, dialogs, navigation, copy }: PressDeps): Promise<null> {
  const picked = await dialogs.pick({ title: plainText(account.label), choices: choicesOf(account) });
  if (picked === 'sign-in') navigation.open(VIEW_IDS.newSession, { focusOn: { runtime: 'claude', account: account.id } });
  if (picked === 'forget') await attempt(dialogs, () => forgetOne({ link, dialogs, navigation }, account));
  if (picked === 'copy') copy(account.dir);
  return null;
}

async function pressAdd({ link, dialogs, navigation }: PressDeps): Promise<SaveNote | null> {
  await attempt(dialogs, () => addAccount({ link, dialogs, navigation }));
  return null;
}

const row = (id: string, title: string, rest: Pick<SettingRow, 'value' | 'press'>): SettingRow => ({ id: `account:${id}`, tab: 'claude', section: 'Claude accounts', title, help: ABOUT, kind: 'action', ...rest });

function accountRow(account: ClaudeAccount): SettingRow {
  const dir = plainText(account.dir);
  const value = account.signedIn ? dir : `${dir} · not signed in`;
  return row(account.id, plainText(account.label), { value, press: (deps) => pressAccount(account, deps) });
}

export function accountRows(accounts: readonly ClaudeAccount[] | null | undefined): SettingRow[] {
  return accounts ? [...accounts.map(accountRow), row('add', 'Add a folder…', { value: '', press: pressAdd })] : [];
}
