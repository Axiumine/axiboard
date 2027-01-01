// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Offers what can be done at a limit (limit.ts): in the status line, in the session's header, in the palette and on its
// key after the prefix.
import type { Session } from '@axiboard/shared/remote/dto';
import { present } from '../../../../src/common/present';
import { useCommands } from '../../ui/command-registry';
import { useLoaded, useShell } from '../../ui/hooks';
import type { Command } from '../../ui/palette-model';
import { useChip } from '../../ui/waiting';
import { attempt, useEvery } from '../attempt';
import { chipText, choicesOf, readOffer, waitOf, type Limited, type Offer } from './limit';

/** How often the usage is looked at again: the pace of the status bar's limits. */
const LOOK_MS = 5 * 60_000;

/** The CLI of an agent's session whose usage is read; null for a plain terminal, another CLI and no session. */
function cliOf(session: Session | undefined): Limited | null {
  if (!session || session.type === 'terminal') return null;
  const cli = session.runtime ?? 'claude';
  return cli === 'claude' || cli === 'codex' ? cli : null;
}

function useOffer(sessionId: string, cli: Limited | null) {
  // A CLI that comes or goes changes which other one is offered.
  const offer = useLoaded(`limit:${cli ?? ''}:${sessionId}`, (link) => (cli ? readOffer(link, cli, sessionId) : Promise.resolve(null)), ['unattended-changed', 'global-settings-changed', 'harnesses-changed']);
  const waits = useLoaded('waits', (link) => (link.has('get-unattended-state') ? link.request('get-unattended-state') : Promise.resolve({ waits: [], night: [] })), ['unattended-changed']);
  useEvery(LOOK_MS, offer.reload);
  const reload = (): void => {
    offer.reload();
    waits.reload();
  };
  return { offer: offer.data ?? null, waits: waits.data?.waits ?? [], reload };
}

/** Does what was chosen of the session in front. */
function useChoose(sessionId: string, offer: Offer | null, reload: () => void) {
  const { link, dialogs, navigation } = useShell();
  const change = async (run: () => Promise<unknown>): Promise<void> => {
    await attempt(dialogs, run);
    reload();
  };
  return async (choice: string): Promise<void> => {
    const wait = waitOf(choice);
    if (wait !== null) await change(() => link.request('cancel-session-wait', wait));
    else if (choice === 'other') navigation.open('sessions.handoff', { sessionId, focusOn: { runtime: present(offer?.other, 'the CLI to go on in') } });
    else if (offer?.waitId) {
      const { waitId } = offer;
      await change(() => link.request('cancel-session-wait', waitId));
    } else await change(() => link.request('continue-at-reset', sessionId));
  };
}

export function useLimit(session: Session | undefined): void {
  const { dialogs } = useShell();
  const sessionId = session?.sessionId ?? '';
  const { offer, waits, reload } = useOffer(sessionId, cliOf(session));
  const choose = useChoose(sessionId, offer, reload);
  const choices = choicesOf(offer, waits);
  const pick = async (): Promise<void> => {
    const picked = await dialogs.pick({ title: offer ? `${offer.label} limit reached` : 'Sessions that wait', choices });
    if (picked !== null) await choose(picked);
  };
  // The two of the session in front have the desktop's words in the palette too; the key opens all of them.
  const own: Command[] = choices.filter(({ id }) => waitOf(id) === null).map(({ id, title }) => ({ id: `limit:${id}`, label: title, group: 'Session', run: () => void choose(id) }));
  useCommands(choices.length ? [{ id: 'limit-reached', label: 'Limit reached, and what waits…', group: 'Session', run: () => void pick() }, ...own] : []);
  // With nothing to choose, as at a limit with no known reset and no other CLI, the bars of the status bar say it.
  const text = choices.length ? chipText(offer, waits.length) : null;
  // The offer of the session in front, which its header says too; else how many others wait.
  useChip('limit', offer ? text : null, () => void pick());
  useChip('waits', offer ? null : text, () => void pick());
}
