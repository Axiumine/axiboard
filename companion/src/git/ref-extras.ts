// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a row offers besides run-git-graph-action: a tag's details, and an archive of a branch, tag or commit.
import { Alert } from 'react-native';

import type { SheetOption } from '@/components/Sheet';
import { attempt, call } from './graph-settings';
import type { Refs } from './history';

type Row = { hash: string; shortHash: string; kind: string; refs?: Refs };
type TagDetails = { tagger: string | null; email: string | null; date: string | null; message: string; commitHash: string };
type Target = { ref: string; refType: 'hash' | 'branch' | 'tag' | 'remote-branch'; remote?: string; suggestedName: string };

function archive(projectId: string, folder: string, target: Target) {
  const make = (format: 'zip' | 'tar') => {
    void attempt('Create archive', async () => {
      const answer = await call<{ error?: string; absPath?: string }>('create-git-graph-archive', [projectId, folder, { ...target, format }], 130_000);
      Alert.alert('Archive created', answer.absPath || 'It is in the Downloads folder of the computer.');
    });
  };
  Alert.alert('Create archive', `${target.suggestedName}, saved in the Downloads folder of the computer.`, [
    { text: 'Cancel', style: 'cancel' },
    { text: 'tar', onPress: () => make('tar') },
    { text: 'zip', onPress: () => make('zip') },
  ]);
}

function tagDetails(projectId: string, folder: string, name: string) {
  void attempt('Tag details', async () => {
    const { tag } = await call<{ error?: string; tag: TagDetails }>('get-git-graph-tag-details', [projectId, folder, name]);
    const who = tag.tagger ? `\nTagger: ${tag.tagger}${tag.email ? ` <${tag.email}>` : ''}` : '';
    Alert.alert(`Tag ${name}`, `Commit: ${tag.commitHash.slice(0, 10)}${who}${tag.date ? `\nDate: ${new Date(tag.date).toLocaleString()}` : ''}${tag.message.trim() ? `\n\n${tag.message.trim()}` : ''}`);
  });
}

export function refExtras(projectId: string, folder: string, row: Row): SheetOption[] {
  if (row.kind !== 'commit') return [];
  const refs = row.refs ?? { heads: [], remotes: [], tags: [] };
  const targets: Target[] = [
    ...refs.heads.map((name) => ({ ref: name, refType: 'branch' as const, suggestedName: name })),
    ...refs.remotes.map(({ remote, name }) => ({ ref: name, refType: 'remote-branch' as const, remote, suggestedName: `${remote}-${name}` })),
    ...refs.tags.map((name) => ({ ref: name, refType: 'tag' as const, suggestedName: name })),
  ];
  if (!targets.length) targets.push({ ref: row.hash, refType: 'hash', suggestedName: row.shortHash });
  return [
    ...refs.tags.map((name) => ({ label: `Tag ${name}: view details`, onPress: () => tagDetails(projectId, folder, name) })),
    ...targets.map((target) => ({ label: `Create archive of ${target.suggestedName}…`, onPress: () => archive(projectId, folder, target) })),
  ];
}
