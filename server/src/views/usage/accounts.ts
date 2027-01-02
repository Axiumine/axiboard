// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The accounts of Claude Code: a folder added by its path or forgotten, and the sign-in in a session of its own.
import type { ClaudeAccount } from '@axiboard/shared/remote/dto';
import { accepted } from '../../ui/attempt';
import type { Shell } from '../../ui/hooks';
import { plainText } from '../../ui/plain-text';
import { VIEW_IDS } from '../links';

type Asked = Pick<Shell, 'link' | 'dialogs' | 'navigation'>;

/** Asks for the folder and adds it; a folder with other files asks once more. Answers its account, null when left. */
export async function addAccount({ link, dialogs }: Pick<Asked, 'link' | 'dialogs'>): Promise<string | null> {
  const folder = (await dialogs.prompt({ title: 'Add a Claude account folder', label: 'Claude folder, such as ~/.claude-work', verb: 'add' }))?.trim();
  if (!folder) return null;
  let answer = await link.request('add-claude-folder', folder, false);
  if (answer.confirm) {
    if (!(await dialogs.confirm({ title: 'Use this folder?', text: answer.confirm, yes: 'Use it', danger: true }))) return null;
    answer = await link.request('add-claude-folder', folder, true);
  }
  return String(accepted(answer, 'The folder could not be added.').id);
}

async function pickAccount({ dialogs }: Asked, title: string, accounts: readonly ClaudeAccount[]): Promise<ClaudeAccount | undefined> {
  const id = await dialogs.pick({ title, choices: accounts.map((account) => ({ id: account.id, title: account.label, detail: account.dir })) });
  return accounts.find((account) => account.id === id);
}

/** Asks, then stops using the folder of this account. */
export async function forgetOne({ link, dialogs }: Asked, account: ClaudeAccount): Promise<void> {
  const text = 'Axiboard stops using this folder and its conversations leave the lists. Its files stay on the computer.';
  if (!(await dialogs.confirm({ title: `Forget ${plainText(account.label)}?`, text, yes: 'Forget', danger: true }))) return;
  accepted(await link.request('forget-claude-folder', account.id), 'The folder could not be forgotten.');
}

export async function forgetAccount(asked: Asked, accounts: readonly ClaudeAccount[]): Promise<void> {
  const added = accounts.filter(({ id }) => id !== 'default');
  if (added.length === 0) {
    asked.dialogs.notice('There is no added account to forget.');
    return;
  }
  const account = await pickAccount(asked, 'Forget which account?', added);
  if (account) await forgetOne(asked, account);
}

/** The sign-in happens in a session: a new one with this account. */
export async function signIn(asked: Asked, accounts: readonly ClaudeAccount[]): Promise<void> {
  const open = accounts.filter(({ signedIn }) => !signedIn);
  if (open.length === 0) {
    asked.dialogs.notice('Every account is signed in.');
    return;
  }
  const account = await pickAccount(asked, 'Sign in which account?', open);
  if (account) asked.navigation.open(VIEW_IDS.newSession, { focusOn: { runtime: 'claude', account: account.id } });
}
