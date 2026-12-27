// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ActivityIndicator, Alert, Pressable, Text } from 'react-native';

import { Chips, ErrorText, Field, formStyles, Label, PrimaryButton, SwitchRow } from '@/components/form';
import { attempt, call, useRepoSettings, type RepoConfig } from '@/git/graph-settings';
import { colors } from '@/theme';
import { Remotes } from './Remotes';
import { TypedField } from './TypedField';

// The key, its label, and whether it is on when the repository says nothing.
const DISPLAY: [string, string, boolean][] = [
  ['showRemoteBranches', 'Show Remote Branches', true],
  ['showRemoteHeads', 'Show Remote HEAD refs', true],
  ['showStashes', 'Show Stashes', true],
  ['showTags', 'Show Tags', true],
  ['showCommitsOnlyReferencedByTags', 'Show commits only reachable via tags', true],
  ['showUncommittedChanges', 'Show Uncommitted Changes', true],
  ['showUntrackedFiles', 'Show Untracked Files', true],
  ['includeCommitsMentionedByReflogs', 'Include commits only mentioned by reflogs', false],
  ['onlyFollowFirstParent', 'Only follow first parent', false],
  ['muteNonAncestors', 'Mute commits not ancestors of HEAD', false],
  ['muteMergeCommits', 'Mute merge commits', true],
  ['useMailmap', 'Use .mailmap', false],
  ['signCommits', 'Sign new commits', false],
  ['signTags', 'Sign new tags', false],
  ['showSignatureStatus', 'Show signature status in Commit Details', false],
];
const ON_OPEN: [string, string, boolean][] = [
  ['onLoadScrollToHead', 'Scroll to HEAD', false],
  ['onLoadShowCheckedOutBranch', 'Show only the checked-out branch', false],
];
const FETCH: [string, string, boolean][] = [
  ['fetchAndPrune', 'Prune when fetching from Remote(s)', false],
  ['fetchAndPruneTags', 'Also prune tags', false],
];

/** One repository's Git Graph settings, as the desktop's drawer. */
export function RepositorySettings({ projectId, folder }: { projectId: string; folder: string }) {
  const { config, remotes, patch } = useRepoSettings(projectId, folder);
  const saved: RepoConfig | undefined = config.data?.config;
  if (!saved) return config.error ? <ErrorText>{config.error.message}</ErrorText> : <ActivityIndicator color={colors.accent} />;
  const switches = (list: [string, string, boolean][]) =>
    list.map(([key, label, byDefault]) => (
      <SwitchRow
        key={key}
        label={label}
        value={typeof saved[key] === 'boolean' ? saved[key] === true : byDefault}
        onChange={(value) => {
          void patch({ [key]: value });
        }}
      />
    ));
  const linking = saved.issueLinking ?? {};
  const link = (change: { regex?: string; url?: string; useGlobally?: boolean }) => {
    const next = { ...linking, ...change };
    // Kept only once it says both what to find and where it leads.
    void patch({ issueLinking: next.regex || next.url ? next : null });
  };
  const avatars = saved.fetchAvatars === true ? 'on' : saved.fetchAvatars === false ? 'off' : 'inherit';
  return (
    <>
      <TypedField
        label="Custom display name"
        value={saved.customDisplayName ?? ''}
        placeholder={folder.split(/[\\/]/).pop()}
        onSave={(value) => {
          void patch({ customDisplayName: value.trim() || null });
        }}
      />
      <Label>Remotes</Label>
      <Remotes
        projectId={projectId}
        folder={folder}
        remotes={remotes.data?.remotes ?? []}
        hidden={saved.perRemoteVisibility ?? {}}
        prune={!!saved.fetchAndPrune}
        pruneTags={!!saved.fetchAndPruneTags}
        onVisible={(name, visible) => {
          void patch({ perRemoteVisibility: { ...saved.perRemoteVisibility, [name]: visible } });
        }}
      />
      <UserDetails projectId={projectId} folder={folder} />
      <Label>Issue Linking</Label>
      <TypedField label="Issue pattern (regular expression)" value={linking.regex ?? ''} onSave={(regex) => link({ regex })} />
      <TypedField label="Issue URL ( is the number)" value={linking.url ?? ''} onSave={(url) => link({ url })} />
      <SwitchRow label="Use for all repositories" value={!!linking.useGlobally} onChange={(useGlobally) => link({ useGlobally })} />
      <Label>Display</Label>
      {switches(DISPLAY)}
      <Label>Commit order</Label>
      <Chips
        items={[
          { key: 'date', label: 'Date' },
          { key: 'author-date', label: 'Author Date' },
          { key: 'topo', label: 'Topological' },
        ]}
        selected={saved.commitsOrder ?? 'date'}
        onSelect={(commitsOrder) => {
          void patch({ commitsOrder });
        }}
      />
      <Label>On Repository Open</Label>
      {switches(ON_OPEN)}
      <TypedField
        label="Show specific branches (comma-separated)"
        value={(saved.onLoadShowSpecificBranches ?? []).join(', ')}
        onSave={(value) => {
          void patch({
            onLoadShowSpecificBranches: value
              .split(',')
              .map((name) => name.trim())
              .filter(Boolean),
          });
        }}
      />
      <Label>Remotes: Fetch and Avatars</Label>
      {switches(FETCH)}
      <Label>Fetch avatars for this repository</Label>
      <Chips
        items={[
          { key: 'inherit', label: 'Inherit Global Preference' },
          { key: 'on', label: 'On' },
          { key: 'off', label: 'Off' },
        ]}
        selected={avatars}
        onSelect={(value) => {
          void patch({ fetchAvatars: value === 'inherit' ? null : value === 'on' });
        }}
      />
      <Pressable
        onPress={() => {
          void attempt('Avatar cache', () => call('clear-git-graph-avatar-cache', []));
        }}
        accessibilityRole="button"
      >
        <Text style={formStyles.link}>Clear Avatar Cache</Text>
      </Pressable>
      <Pressable
        onPress={() => {
          void attempt('Export', async () => {
            const answer = await call<{ error?: string; path?: string }>('export-git-graph-repo-config', [projectId, folder]);
            Alert.alert('Exported', answer.path ?? 'The configuration is in the repository.');
          });
        }}
        accessibilityRole="button"
      >
        <Text style={formStyles.link}>Export Repository Configuration</Text>
      </Pressable>
    </>
  );
}

type Identity = { name?: string | null; email?: string | null };

/** Git's user name and email, for this repository or for all of them. */
function UserDetails({ projectId, folder }: { projectId: string; folder: string }) {
  const client = useQueryClient();
  const key = ['git-user-details', projectId, folder];
  const read = useQuery({ queryKey: key, queryFn: () => call<{ error?: string; details?: { local?: Identity; global?: Identity } }>('get-git-graph-user-details', [projectId, folder]) });
  const [typed, setTyped] = useState<{ name?: string; email?: string }>({});
  const [global, setGlobal] = useState(false);
  const current = (global ? read.data?.details?.global : read.data?.details?.local) ?? {};
  const name = typed.name ?? current.name ?? '';
  const email = typed.email ?? current.email ?? '';
  const save = async () => {
    // An emptied field removes the setting.
    await attempt('User details', () => call('run-git-graph-action', [projectId, folder, 'setUserDetails', { global, name: name.trim() || null, email: email.trim() || null }]));
    await client.invalidateQueries({ queryKey: key });
    setTyped({});
  };
  return (
    <>
      <Label>User Details</Label>
      <Chips
        items={[
          { key: 'local', label: 'This repository' },
          { key: 'global', label: 'All repositories' },
        ]}
        selected={global ? 'global' : 'local'}
        onSelect={(scope) => {
          setGlobal(scope === 'global');
          setTyped({});
        }}
      />
      <Field value={name} onChangeText={(value) => setTyped({ ...typed, name: value })} placeholder="User name" accessibilityLabel="User name" />
      <Field value={email} onChangeText={(value) => setTyped({ ...typed, email: value })} placeholder="Email" keyboardType="email-address" accessibilityLabel="Email" />
      <PrimaryButton
        compact
        label="Save user details"
        disabled={!read.data}
        onPress={() => {
          void save();
        }}
      />
    </>
  );
}
