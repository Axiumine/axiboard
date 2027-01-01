// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Save as a trial for…": work that was turned down becomes a case of an agent, filled in and not saved until the user
// saves it.
import { TRIAL_WORDS } from '@axiboard/shared/agents-away-trials';
import type { TrialDraftRequest } from '@axiboard/shared/remote/dto-agents-trials';
import { attempt } from '../../ui/attempt';
import type { Shell } from '../../ui/hooks';
import { plainText } from '../../ui/kit';
import { ask, request } from './data';
import { waitingTrial } from './trial-pending';

/** @public Called by the views of pull requests and of the merge queue, on work that was turned down. */
export async function saveAsTrial({ link, dialogs, navigation }: Pick<Shell, 'link' | 'dialogs' | 'navigation'>, work: TrialDraftRequest): Promise<void> {
  await attempt(dialogs, async () => {
    const agents = (await ask(link, 'get-agent-profiles')).filter((agent) => agent.status === 'active');
    if (!agents.length) {
      dialogs.notice(TRIAL_WORDS.noAgentForTrial, 'error');
      return;
    }
    const agentId = await dialogs.pick({ title: TRIAL_WORDS.saveAsHead, choices: agents.map(({ id, name }) => ({ id, title: plainText(name) })) });
    if (agentId === null) return;
    const draft = await request(link, 'draft-agent-trial', work);
    waitingTrial.set(() => ({ agentId, draft }));
    navigation.open('agents.page', { focusOn: { id: agentId, tab: 'trials' } });
  });
}
