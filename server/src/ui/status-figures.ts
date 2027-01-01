// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Reads what the status bar says, at the desktop's pace: the memory and the disk every 15 seconds, the limits every 5
// minutes, Claude's of the account of the session in front when there are more accounts. The access of the phones is
// read once, and then as the engine says it changes.
import { fieldsOf, quotaGroup, type QuotaGroup } from '@axiboard/shared/quota-bars';
import { resourceStatus } from '@axiboard/shared/usage-chart';
import { useEffect, useState } from 'react';
import type { Link } from '../link/link';
import { connectedIds, statusOf } from '../views/access/remote-model';
import { useEvery } from './every';
import { useEngineEvent, useLoaded, type Loaded } from './hooks';
import type { LiveSessions } from './live-sessions';
import { isOpen } from './sidebar-model';
import type { Figures, Resources } from './status-model';
import { readVersion } from './update';

const RESOURCES_MS = 15_000;
const QUOTA_MS = 5 * 60_000;
/** How long what is done stays. */
const DONE_MS = 3000;
/** When a session that has just started is asked again which account it is on. */
const PENDING_MS = 2000;

/** The archived sessions count too, as on the desktop. */
function useCounts(data: LiveSessions): Figures['counts'] {
  const all = useLoaded('status-sessions', (link) => link.request('get-projects', true), ['projects-changed']);
  if (!all.data) return null;
  const sessions = all.data.flatMap((folder) => folder.sessions);
  const running = Object.keys(data.live).filter((id) => isOpen(data, id)).length;
  const projects = data.projects.filter((project) => project.status === 'active').length;
  return { running, sessions, folders: all.data.length, projects };
}

function useResources(): Resources {
  const usage = useLoaded('status-usage', async (link) => (link.has('get-process-usage') ? link.request('get-process-usage') : null));
  useEvery(RESOURCES_MS, usage.reload);
  return resourceStatus(usage.data);
}

interface Claude {
  readonly group: QuotaGroup | null;
  readonly unread: string;
  /** The session has not said yet which account it is on. */
  readonly pending?: boolean;
}

const NONE: Claude = { group: null, unread: '' };

/** Why an account with no bars has none, when its usage could not be read. */
function whyNone(usage: unknown, label: string): string {
  const { _error: failed, _rateLimited: limited } = fieldsOf(usage);
  return failed || limited ? `Claude (${label}) n/a` : '';
}

/** With more than one account, the bars of the one the session in front runs with, which they name. */
async function claudeOf(link: Link, sessionId: string): Promise<Claude> {
  if (!link.has('get-usage')) return NONE;
  const answer = link.has('get-claude-accounts') ? await link.request('get-claude-accounts', sessionId || null) : null;
  if (!answer || answer.accounts.length < 2) return { group: quotaGroup('Claude', await link.request('get-usage')), unread: '' };
  // A session that has just started has no bars until its account is known: never another's.
  if (answer.pending) return { ...NONE, pending: true };
  const usage = await link.request('get-usage', answer.current);
  const label = answer.accounts.find((account) => account.id === answer.current)?.label ?? answer.current;
  const group = quotaGroup('Claude', usage, label);
  return { group, unread: group ? '' : whyNone(usage, label) };
}

/** The desktop hears which account a new session is on; here it is asked again until the session has one. */
function useAskAgain({ data, reload }: Loaded<Claude>): void {
  useEffect(() => {
    if (!data?.pending) return undefined;
    const timer = setTimeout(reload, PENDING_MS);
    timer.unref();
    return () => clearTimeout(timer);
  }, [data, reload]);
}

function useQuotaGroups(front: string): Pick<Figures, 'quotas' | 'unread'> {
  const accounts = useLoaded('status-accounts', async (link) => (link.has('get-claude-accounts') ? link.request('get-claude-accounts') : null));
  // With one account, another session in front changes no bar, and nothing is asked again.
  const session = (accounts.data?.accounts.length ?? 0) > 1 ? front : '';
  const claude = useLoaded(`status-claude:${session}`, (link) => claudeOf(link, session));
  useAskAgain(claude);
  const codex = useLoaded('status-codex', async (link) => (link.has('get-codex-usage') ? quotaGroup('Codex', await link.request('get-codex-usage')) : null));
  useEvery(QUOTA_MS, () => {
    accounts.reload();
    claude.reload();
    codex.reload();
  });
  const groups = [claude.data?.group, codex.data].flatMap((group) => (group ? [group] : []));
  return { quotas: groups, unread: claude.data?.unread ?? '' };
}

/** What the engine says it does; what it says is done stays a moment. */
function useActivity(): string {
  const [said, setSaid] = useState({ text: '', done: false });
  useEngineEvent(({ event, args }) => {
    if (event !== 'status-update') return;
    const [text, type] = args;
    setSaid({ text: typeof text === 'string' ? text : '', done: type === 'done' });
  });
  useEffect(() => {
    if (!said.done) return undefined;
    const timer = setTimeout(() => setSaid({ text: '', done: false }), DONE_MS);
    timer.unref();
    return () => clearTimeout(timer);
  }, [said]);
  return said.text;
}

function phoneOf(answer: unknown): Figures['phone'] {
  const status = statusOf(answer);
  const { enabled, running, error, paired } = status;
  // On and neither listening nor failed is on its way.
  if (!enabled || (!running && !error)) return null;
  return { failed: !running, connected: connectedIds(status).size, paired };
}

function usePhone(): Figures['phone'] {
  const read = useLoaded('status-phone', (link) => link.computer('remote-access-status'));
  const [sent, setSent] = useState<unknown>(null);
  useEngineEvent(({ event, args }) => {
    if (event === 'remote-access-status') setSent(args[0]);
  });
  return phoneOf(sent ?? read.data);
}

export function useStatusFigures(data: LiveSessions, front: string): Figures {
  const counts = useCounts(data);
  const resources = useResources();
  const { quotas, unread } = useQuotaGroups(front);
  const activity = useActivity();
  const phone = usePhone();
  const version = useLoaded('status-version', readVersion);
  return { counts, resources, quotas, unread, activity, phone, version: version.data };
}
