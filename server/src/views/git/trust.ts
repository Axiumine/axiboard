// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A repository's own Git Graph settings, committed at its root: applied only after the user says so, as on the
// desktop, which asks once while it runs.
import type { RepoConfig } from '@axiboard/shared/git-graph-options';
import { EXTERNAL_CONFIG_FILENAME, summarizeExternalConfig, trustLines } from '@axiboard/shared/git-graph-trust';
import { useEffect } from 'react';
import type { Link } from '../../link/link';
import type { Dialogs } from '../../ui/contract';
import { useShell } from '../../ui/hooks';
import { attempt, refused } from './failure';
import type { Versions } from './vcs';

/** The repositories asked about while the program runs. */
const asked = new Set<string>();

interface Asking {
  readonly link: Link;
  readonly dialogs: Dialogs;
  readonly id: string;
  readonly folder: string;
}

/** What the file would set; null when there is none, or it sets nothing that can be read. */
async function summaryOf({ link, folder }: Asking): Promise<Record<string, unknown> | null> {
  try {
    const file = await link.request('read-project-file', folder, EXTERNAL_CONFIG_FILENAME);
    const parsed: unknown = JSON.parse(file.content ?? '');
    return summarizeExternalConfig(parsed);
  } catch {
    return null;
  }
}

/** Asks, and keeps the answer. Answers whether something was kept. */
async function askTrust(asking: Asking): Promise<boolean> {
  const { link, dialogs, id, folder } = asking;
  const summary = await summaryOf(asking);
  if (!summary) return false;
  const text = [`${folder} defines custom Git Graph settings, committed at its root. Apply them?`, ...trustLines(summary)].join('\n');
  const trust = await dialogs.confirm({ title: 'Repository-Defined Settings', text, yes: 'Trust and Apply', allows: true });
  return attempt(dialogs, 'Repository settings', async () => refused(await link.request('trust-git-graph-repo-config', id, folder, trust)));
}

/** Asks about the first repository read whose settings are not trusted and were not asked about. */
export function useTrust(versions: Versions, configs: Readonly<Record<string, RepoConfig>>, reload: () => void): void {
  const { link, dialogs } = useShell();
  useEffect(() => {
    if (versions.vcs !== 'git' || !link.has('trust-git-graph-repo-config')) return;
    const found = Object.entries(configs).find(([folder, config]) => config['trustedExternalConfig'] !== true && !asked.has(folder));
    if (!found) return;
    const [folder] = found;
    asked.add(folder);
    void askTrust({ link, dialogs, id: versions.id, folder }).then((kept) => {
      if (kept) reload();
    });
  });
}
