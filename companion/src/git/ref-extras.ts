// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a row offers besides run-git-graph-action: a tag's details, the issue and the new pull request of a branch, and an
// archive of a branch, tag or commit, downloaded here.
import { Alert, Linking } from 'react-native';

import type { SheetOption } from '@/components/Sheet';
import { downloadPrepared, PREPARE_TIMEOUT_MS } from '@/downloads/prepared';
import { DEVICE } from '@/shell/words';
import { request } from '@/store/connection';
import { attempt, call, type Remote, type RepoConfig } from './graph-settings';
import type { Refs } from './history';
import { issueUrl, pullRequestUrl } from '@axiboard/shared/git-forge-links';
import { archiveTargets, type ArchiveTarget } from '@axiboard/shared/git-graph-actions';

type Row = { hash: string; shortHash: string; kind: 'commit' | 'stash' | 'uncommitted'; refs?: Refs };
type TagDetails = { tagger: string | null; email: string | null; date: string | null; message: string; commitHash: string };

/** The repository of a row, with what its menus are made from. */
export type RowPlace = {
  projectId: string;
  folder: string;
  config: RepoConfig | undefined;
  remotes: readonly Remote[];
  currentBranch: string | null;
  /** Whether the computer makes an archive for this device to download; one from before leaves it in its own Downloads folder. */
  canDownload: boolean;
};

function archive({ projectId, folder, canDownload }: RowPlace, target: ArchiveTarget) {
  const make = (format: 'zip' | 'tar') => {
    if (canDownload) {
      void downloadPrepared(() => request('prepare-git-graph-archive', [projectId, folder, { ...target, format }], { timeoutMs: PREPARE_TIMEOUT_MS }));
      return;
    }
    void attempt('Create archive', async () => {
      const answer = await call<{ error?: string; absPath?: string }>('create-git-graph-archive', [projectId, folder, { ...target, format }], 130_000);
      Alert.alert('Archive created', answer.absPath || 'It is in the Downloads folder of the computer.');
    });
  };
  Alert.alert('Create archive', `${target.suggestedName}, ${canDownload ? `downloaded to this ${DEVICE}` : 'saved in the Downloads folder of the computer'}.`, [
    { text: 'Cancel', style: 'cancel' },
    { text: 'tar', onPress: () => make('tar') },
    { text: 'zip', onPress: () => make('zip') },
  ]);
}

/** The issue and the new pull request of each branch of a row, once for each page. */
function links({ config, remotes, currentBranch }: RowPlace, refs: Refs): SheetOption[] {
  const from = { provider: config?.pullRequestProvider, remotes, defaultBranch: currentBranch };
  const seen = new Set<string>();
  const link = (label: string, url: string | null): SheetOption[] => {
    if (!url || seen.has(url) || !/^https?:\/\//i.test(url)) return [];
    seen.add(url);
    return [{ label, onPress: () => void Linking.openURL(url).catch((error: unknown) => Alert.alert('Could not open it', String(error))) }];
  };
  const branches = [...refs.heads.map((name) => ({ name, remote: undefined, shown: name })), ...refs.remotes.map(({ remote, name }) => ({ name, remote, shown: `${remote}/${name}` }))];
  return branches.flatMap(({ name, remote, shown }) => [...link(`View Issue of ${shown}`, issueUrl(config?.issueLinking, name)), ...link(`Create Pull Request of ${shown}…`, pullRequestUrl(from, name, remote))]);
}

function tagDetails(projectId: string, folder: string, name: string) {
  void attempt('Tag details', async () => {
    const { tag } = await call<{ error?: string; tag: TagDetails }>('get-git-graph-tag-details', [projectId, folder, name]);
    const who = tag.tagger ? `\nTagger: ${tag.tagger}${tag.email ? ` <${tag.email}>` : ''}` : '';
    Alert.alert(`Tag ${name}`, `Commit: ${tag.commitHash.slice(0, 10)}${who}${tag.date ? `\nDate: ${new Date(tag.date).toLocaleString()}` : ''}${tag.message.trim() ? `\n\n${tag.message.trim()}` : ''}`);
  });
}

export function refExtras(place: RowPlace, row: Row, canArchive: boolean): SheetOption[] {
  if (row.kind !== 'commit') return [];
  const refs = row.refs ?? { heads: [], remotes: [], tags: [] };
  return [
    ...links(place, refs),
    ...refs.tags.map((name) => ({ label: `Tag ${name}: view details`, onPress: () => tagDetails(place.projectId, place.folder, name) })),
    ...(canArchive ? archiveTargets(row).map((target) => ({ label: `Create archive of ${target.suggestedName}…`, onPress: () => archive(place, target) })) : []),
  ];
}
