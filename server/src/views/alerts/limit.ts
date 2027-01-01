// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The limit of the CLI of the session in front, as the desktop's status bar tells it: "Continue at 16:10", another CLI
// to continue in, and the sessions that wait to go on.
import { continueText } from '@axiboard/shared/agents-away-unattended';
import { limitReached } from '@axiboard/shared/quota-bars';
import type { WaitView } from '@axiboard/shared/remote/dto-agents-unattended';
import type { Choice } from '../../ui/contract';
import type { Link } from '../../link/link';

/** The CLIs whose usage Axiboard reads. */
export type Limited = 'claude' | 'codex';

export interface Offer {
  /** The CLI's name, as the computer has it. */
  readonly label: string;
  /** Another CLI to go on in; none when there is none, or the user turned the offer off. */
  readonly other: string | undefined;
  /** When the limit resets; null when that is not known. */
  readonly resetsAt: number | null;
  /** The wait that goes on at that time, once it was chosen. */
  readonly waitId: string | null;
}

/** The usage of the account of this session: with more than one, never another's. */
async function claudeUsage(link: Link, sessionId: string): Promise<unknown> {
  const found = link.has('get-claude-accounts') ? await link.request('get-claude-accounts', sessionId) : null;
  // A session that has just started has no account yet.
  if (found?.pending) return null;
  return link.request('get-usage', found && found.accounts.length > 1 ? found.current : undefined);
}

const usageOf = (link: Link, cli: Limited, sessionId: string): Promise<unknown> => (cli === 'codex' ? link.request('get-codex-usage') : claudeUsage(link, sessionId));

const NOT_WAITING = { resetsAt: null, waitId: null };

/** null while the CLI of the session has quota left. */
export async function readOffer(link: Link, cli: Limited, sessionId: string): Promise<Offer | null> {
  if (!limitReached(cli, await usageOf(link, cli, sessionId))) return null;
  const [harnesses, settings, at] = await Promise.all([link.request('get-harnesses'), link.request('get-global-settings'), link.has('get-continue-at') ? link.request('get-continue-at', sessionId) : NOT_WAITING]);
  const other = settings.values.offerOtherCli === false ? undefined : harnesses.find((one) => one.enabled && one.id !== cli)?.id;
  return { label: harnesses.find((one) => one.id === cli)?.label ?? cli, other, resetsAt: at.resetsAt, waitId: at.waitId };
}

const otherText = (label: string): string => `${label} limit reached. Continue in another CLI`;

const WAIT = 'wait:';

/** What can be chosen: of the session in front first, then each that waits to go on, to stop it. */
export function choicesOf(offer: Offer | null, waits: readonly WaitView[]): Choice[] {
  const resets = offer?.resetsAt ?? null;
  const at = resets === null ? [] : [{ id: 'continue', title: continueText(resets, !!offer?.waitId) }];
  const other = offer?.other ? [{ id: 'other', title: otherText(offer.label) }] : [];
  const waiting = waits.filter(({ id }) => id !== offer?.waitId).map(({ id, session, text }) => ({ id: `${WAIT}${id}`, title: `Stop waiting: ${session}`, detail: text }));
  return [...at, ...other, ...waiting];
}

/** The wait a choice stops; null for another choice. */
export const waitOf = (choice: string): string | null => (choice.startsWith(WAIT) ? choice.slice(WAIT.length) : null);

/** What the status line says: that the session goes on by itself, that it is stopped at a limit, or that others wait. */
export function chipText(offer: Offer | null, waits: number): string | null {
  if (offer?.waitId && offer.resetsAt !== null) return continueText(offer.resetsAt, true).replace('. Cancel', '');
  if (offer) return `${offer.label} limit`;
  if (waits === 0) return null;
  return waits === 1 ? '1 waits to go on' : `${waits} wait to go on`;
}
