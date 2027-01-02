// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the History's menu opens in the terminal's views of a forge: the form of a new request for a branch, as the
// repository's Pull Request Creation says, and the page of an issue of the project's own forge. Where there is no such
// page the address is shown (link-dialogs.ts): the desktop opens a browser instead.
import { remoteInfo, type PullRequestProvider } from '@axiboard/shared/git-forge-links';
import { VIEW_IDS } from '../links';
import type { ActionDialog } from './action-dialog';
import { linkDialog } from './link-dialogs';

export interface ForgePlace {
  /** The repository must be on it. */
  readonly service: 'github' | 'gitlab';
  readonly viewId: string;
  readonly focusOn: Readonly<Record<string, string>>;
}

interface Remote {
  readonly name: string;
  readonly url?: string | undefined;
}

const named = (remotes: readonly Remote[], name: string | undefined, otherwise: Remote | undefined): Remote | undefined => remotes.find((remote) => remote.name === name) ?? otherwise;

/** The form of a new request for a branch; null where the form cannot do what the setting says. */
export function requestPlace(provider: PullRequestProvider | null, remotes: readonly Remote[], branch: { readonly name: string; readonly remote?: string | undefined }): ForgePlace | null {
  const service = provider?.kind;
  if (!provider || (service !== 'github' && service !== 'gitlab')) return null;
  // The remotes as the address takes them (shared/src/git-forge-links.ts, pullRequestUrl).
  const source = named(remotes, provider.sourceRemote || branch.remote, remotes[0]);
  const into = named(remotes, provider.destRemote, source);
  // From one remote into another is from a fork: the form takes two branches of one repository.
  if (!into || into !== source) return null;
  const base = provider.destBranch ? { base: provider.destBranch } : {};
  return { service, viewId: service === 'github' ? VIEW_IDS.pulls : VIEW_IDS.mergeRequests, focusOn: { new: '1', head: branch.name, remote: into.name, ...base } };
}

/** What follows a repository's address in an issue's: GitLab's has '-/' before it. */
const ISSUE_PATH = /^(-\/)?issues\/(\d+)\/?$/;

const isGitHub = (host: string): boolean => host.includes('github') || host.endsWith('.ghe.com');

/** The page of an issue whose address is of one of the repository's remotes. */
export function issuePlace(url: string, remotes: readonly Remote[]): ForgePlace | null {
  for (const remote of remotes) {
    const at = remoteInfo(remote.url);
    if (!at) continue;
    const prefix = `https://${at.host}/${at.owner}/${at.repo}/`;
    if (!url.toLowerCase().startsWith(prefix.toLowerCase())) continue;
    // The address without its query and its fragment.
    const found = ISSUE_PATH.exec(url.slice(prefix.length).split(/[#?]/, 1).join(''));
    if (!found) continue;
    const service = !found[1] && isGitHub(at.host) ? 'github' : 'gitlab';
    return { service, viewId: service === 'github' ? VIEW_IDS.issues : VIEW_IDS.gitlabIssues, focusOn: { number: String(found[2]), remote: remote.name } };
  }
  return null;
}

/** What View Issue takes of a row's menu. */
interface Asking {
  readonly facts: { readonly hg: boolean; readonly remoteList: readonly Remote[] };
  readonly does: {
    readonly open: (dialog: ActionDialog) => void;
    readonly forge: (place: ForgePlace, otherwise: () => void) => Promise<void>;
  };
}

/** View Issue: its page here where the address is of the project's own forge, else the address. */
export function viewIssue({ facts, does }: Asking, url: string): unknown {
  const show = (): void => does.open(linkDialog('View Issue', url));
  const place = facts.hg ? null : issuePlace(url, facts.remoteList);
  if (place) return does.forge(place, show);
  show();
  return undefined;
}
