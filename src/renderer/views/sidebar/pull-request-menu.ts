// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The pull requests in a session's menu: open one, link one that Axiboard did
// not find by itself, take one away.
import type { SessionPullRequest } from '../../../../shared/src/session-next-step';
import { pullRequestsOf } from '../../state/session-pull-requests';
import { alertOnTarget } from '../../ui/overlay-target';
import { showPromptDialog } from '../../ui/prompt-dialog';
import { failedPullRequest, sendBack } from '../unattended/SendBack';

// A type, not an interface: the menus take items with any other field.
export type PullRequestMenuItem = {
  label: string;
  hint?: string;
  onClick?: () => unknown;
  submenu?: PullRequestMenuItem[];
};

const HINT_MAX = 40;
const nameOf = ({ repo, number }: SessionPullRequest): string => `${repo.slice(repo.indexOf('/') + 1)}#${number}`;
const shortOf = (title: string): string => (title.length > HINT_MAX ? `${title.slice(0, HINT_MAX - 1)}…` : title);

async function linkOne(sessionId: string): Promise<void> {
  const address = await showPromptDialog({
    title: 'Link a pull request',
    label: 'Address on GitHub',
    placeholder: 'https://github.com/owner/repo/pull/12',
    confirm: 'Link',
    help: 'The pull requests that Claude Code makes are linked by themselves.',
  });
  if (!address) return;
  const answer = await window.api.linkPullRequest(sessionId, address);
  if ('error' in answer) alertOnTarget(answer.error);
}

/** "Send back to <agent>" for an agent's session whose pull request has failed checks. */
function sendBackItems(sessionId: string, agentName: unknown, linked: readonly SessionPullRequest[]): PullRequestMenuItem[] {
  const failed = failedPullRequest(linked);
  if (!failed || typeof agentName !== 'string' || !agentName) return [];
  return [{ label: `Send back to ${agentName}`, hint: nameOf(failed), onClick: () => sendBack(sessionId, failed.url) }];
}

export function pullRequestMenuItems(session: { sessionId: string; type?: string; agentName?: unknown }): PullRequestMenuItem[] {
  const { sessionId, type } = session;
  if (type === 'terminal') return [];
  const link: PullRequestMenuItem = { label: 'Link pull request…', onClick: () => linkOne(sessionId) };
  const linked = pullRequestsOf(sessionId);
  if (!linked.length) return [link];
  return [
    ...sendBackItems(sessionId, session.agentName, linked),
    {
      label: 'Pull requests',
      submenu: [...linked.map((pr) => ({ label: `Open ${nameOf(pr)}`, hint: shortOf(pr.title), onClick: () => window.api.openExternal(pr.url) })), link, ...linked.map((pr) => ({ label: `Unlink ${nameOf(pr)}`, onClick: () => window.api.unlinkPullRequest(sessionId, pr.url) }))],
    },
  ];
}
