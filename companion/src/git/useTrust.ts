// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git Graph settings that a repository has in a file committed at its root: applied only after a yes, as on the
// desktop, which asks once for each repository while it runs.
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Alert } from 'react-native';

import { request, useCapability, useConnection } from '@/store/connection';
import type { RepoConfig } from '@axiboard/shared/git-graph-options';
import { EXTERNAL_CONFIG_FILENAME, summarizeExternalConfig, trustLines } from '@axiboard/shared/git-graph-trust';
import { attempt, call, configKey } from './graph-settings';

/** The repositories asked about since the app started, each with its computer. */
const asked = new Set<string>();

/** What the file would set; null when there is none, or nothing in it can be read. */
async function summaryOf(folder: string): Promise<Record<string, unknown> | null> {
  try {
    const file = await request('read-project-file', [folder, EXTERNAL_CONFIG_FILENAME]);
    return summarizeExternalConfig(JSON.parse(file.content ?? ''));
  } catch {
    return null;
  }
}

const question = (folder: string, summary: Record<string, unknown>): Promise<boolean> =>
  new Promise((resolve) => {
    const text = `${folder}\n\nThis repository defines custom Git Graph settings, committed at its root. Apply them?`;
    Alert.alert(
      'Repository-Defined Settings',
      [text, trustLines(summary).join('\n')].filter(Boolean).join('\n\n'),
      [
        { text: 'Not Now', style: 'cancel', onPress: () => resolve(false) },
        { text: 'Trust and Apply', onPress: () => resolve(true) },
      ],
      { cancelable: false },
    );
  });

/** Asks about the first repository shown whose own settings are not trusted, then about the next. `configs` are in the order of `folders`. */
export function useTrust(projectId: string, folders: readonly string[], configs: readonly (RepoConfig | undefined)[], active: boolean): void {
  const supported = useCapability('trust-git-graph-repo-config');
  const computer = useConnection((s) => s.desktop?.deviceId ?? '');
  const client = useQueryClient();
  const [, setTurn] = useState(0);
  const next = active && supported ? folders.find((folder, index) => configs[index] && configs[index]['trustedExternalConfig'] !== true && !asked.has(`${computer}\n${folder}`)) : undefined;
  useEffect(() => {
    if (!next) return;
    asked.add(`${computer}\n${next}`);
    const ask = async () => {
      const summary = await summaryOf(next);
      if (summary) {
        const trust = await question(next, summary);
        await attempt('Repository settings', () => call('trust-git-graph-repo-config', [projectId, next, trust]));
        await client.invalidateQueries({ queryKey: configKey(projectId, next) });
      }
      setTurn((turn) => turn + 1);
    };
    void ask();
  }, [next, computer, projectId, client]);
}
