// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Claude account of a project's sessions, which is a folder (CLAUDE_CONFIG_DIR): Automatic, one there is, or a new
// one, as the desktop's picker.
import type { ClaudeAccount, Project } from '@axiboard/shared/remote/dto';
import { accepted, attempt } from '../../ui/attempt';
import { change, type Deps } from '../sessions/session-actions';
import { addAccount } from '../usage/accounts';

const NEW = 'new';

const NEW_HINT = 'Used by the new sessions and terminals of this project. A conversation already there stays in its own account. In a new folder, Claude Code asks you to sign in.';

/** What "Automatic" led to the last time in this folder, when known. */
const automatic = (last: ClaudeAccount | undefined): string => (last ? `local.sh or the shell: last time ${last.label}` : 'local.sh or the shell');

async function pickAccount(deps: Deps, project: Project): Promise<string | null> {
  const { accounts, lastUsed } = accepted(await deps.link.computer('get-claude-accounts', null, project.root));
  const choices = [
    { id: '', title: 'Automatic', detail: automatic(accounts.find((account) => account.id === lastUsed)) },
    ...accounts.map((account) => ({ id: account.id, title: account.label, detail: account.signedIn ? account.dir : `${account.dir} · not signed in` })),
    { id: NEW, title: 'New folder…', detail: NEW_HINT },
  ];
  const picked = await deps.dialogs.pick({ title: `Claude account — ${project.name}`, choices, initial: project.claudeConfigDir ?? '' });
  return picked === NEW ? await addAccount(deps) : picked;
}

export async function chooseAccount(deps: Deps, project: Project): Promise<void> {
  await attempt(deps.dialogs, async () => {
    const picked = await pickAccount(deps, project);
    if (picked !== null) await change(deps, 'update-project', project.id, { claudeConfigDir: picked || null });
  });
}
