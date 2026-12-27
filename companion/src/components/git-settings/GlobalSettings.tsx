// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useState } from 'react';
import { ActivityIndicator, Pressable, Text } from 'react-native';

import { Chips, ErrorText, formStyles, Label, SwitchRow } from '@/components/form';
import { attempt, call, useGlobalPreferences, type Preferences } from '@/git/graph-settings';
import { colors } from '@/theme';
import { TypedField } from './TypedField';

type Options = [string, string][];
const CHOICES: [string, string, Options][] = [
  [
    'dateFormat',
    'Date format',
    [
      ['date-time', 'Date & Time'],
      ['date-only', 'Date Only'],
      ['iso', 'ISO Date & Time'],
      ['iso-date-only', 'ISO Date Only'],
      ['relative', 'Relative'],
    ],
  ],
  [
    'dateType',
    'Date type',
    [
      ['author', 'Author Date'],
      ['commit', 'Commit Date'],
    ],
  ],
  [
    'graphStyle',
    'Graph style',
    [
      ['rounded', 'Rounded'],
      ['angular', 'Angular'],
    ],
  ],
  [
    'graphUncommittedChangesStyle',
    'Uncommitted changes marker',
    [
      ['openAtUncommitted', 'At the Uncommitted Changes'],
      ['openAtCheckedOutCommit', 'At the Checked Out Commit'],
    ],
  ],
  [
    'referenceLabelAlignment',
    'Reference labels',
    [
      ['normal', 'Normal'],
      ['branches-left-tags-right', 'Branches left, tags right'],
      ['branches-on-graph-tags-right', 'Branches on the graph, tags right'],
    ],
  ],
  [
    'fileViewType',
    'File list layout',
    [
      ['tree', 'File Tree'],
      ['list', 'File List'],
    ],
  ],
  [
    'repositoryDropdownOrder',
    'Repository order',
    [
      ['attachmentOrder', 'Order Attached'],
      ['name', 'Name'],
      ['fullPath', 'Full Path'],
    ],
  ],
];
const FLAGS: [string, string, boolean][] = [
  ['combineLocalAndRemoteBranchLabels', 'Combine local and remote branch labels', true],
  ['markdownRendering', 'Render Markdown in commit messages', true],
  ['compactFolders', 'Compact single-child folders', true],
  ['loadMoreAutomatically', 'Load more automatically on scroll', true],
  ['fetchAvatars', 'Fetch avatars by default', false],
];
const COUNTS: [string, string, number][] = [
  ['initialLoad', 'Initial commits loaded', 300],
  ['loadMore', '"Load More" batch size', 100],
];

const object = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' ? (value as Record<string, unknown>) : {});

/** The preferences of the Git Graph for every repository, as the desktop's Global Preferences. */
export function GlobalSettings() {
  const { read, patch } = useGlobalPreferences();
  const prefs = read.data?.preferences;
  const [advanced, setAdvanced] = useState('');
  const [wrong, setWrong] = useState('');
  if (!prefs) return read.error ? <ErrorText>{read.error.message}</ErrorText> : <ActivityIndicator color={colors.accent} />;
  const columns = object(prefs.columnVisibility);
  const details = object(prefs.commitDetailsView);
  const saveAdvanced = (text: string) => {
    setAdvanced(text);
    if (!text.trim()) return;
    let change: Preferences;
    try {
      change = object(JSON.parse(text));
      setWrong('');
    } catch (error) {
      setWrong(`Could not parse: ${error instanceof Error ? error.message : String(error)}`);
      return;
    }
    void patch(change).then((done) => {
      if (done) setAdvanced('');
    });
  };
  return (
    <>
      {CHOICES.map(([key, label, options]) => (
        <Choice
          key={key}
          label={label}
          options={options}
          selected={String(prefs[key] ?? options[0][0])}
          onSelect={(value) => {
            void patch({ [key]: value });
          }}
        />
      ))}
      <TypedField
        label="Lane colours (one hex colour per line)"
        multiline
        value={((prefs.graphColours as string[] | undefined) ?? []).join('\n')}
        onSave={(value) => {
          const graphColours = value
            .split('\n')
            .map((line) => line.trim())
            .filter(Boolean);
          if (graphColours.length) void patch({ graphColours });
        }}
      />
      <Label>Columns</Label>
      {['date', 'author', 'commit'].map((name) => (
        <SwitchRow
          key={name}
          label={name[0].toUpperCase() + name.slice(1)}
          value={columns[name] !== false}
          onChange={(value) => {
            void patch({ columnVisibility: { ...columns, [name]: value } });
          }}
        />
      ))}
      <Choice
        label="Commit details location"
        options={[
          ['inline', 'Inline'],
          ['docked', 'Docked to Bottom'],
        ]}
        selected={String(details.location ?? 'inline')}
        onSelect={(location) => {
          void patch({ commitDetailsView: { ...details, location } });
        }}
      />
      <SwitchRow
        label="Auto-center when opened"
        value={details.autoCenter !== false}
        onChange={(autoCenter) => {
          void patch({ commitDetailsView: { ...details, autoCenter } });
        }}
      />
      {FLAGS.map(([key, label, byDefault]) => (
        <SwitchRow
          key={key}
          label={label}
          value={typeof prefs[key] === 'boolean' ? prefs[key] === true : byDefault}
          onChange={(value) => {
            void patch({ [key]: value });
          }}
        />
      ))}
      {COUNTS.map(([key, label, fallback]) => (
        <TypedField
          key={key}
          label={label}
          value={String(prefs[key] ?? fallback)}
          onSave={(value) => {
            void patch({ [key]: Math.max(1, Number(value) || fallback) });
          }}
        />
      ))}
      <Pressable
        onPress={() => {
          void attempt('Avatar cache', () => call('clear-git-graph-avatar-cache', []));
        }}
        accessibilityRole="button"
      >
        <Text style={formStyles.link}>Clear Avatar Cache</Text>
      </Pressable>
      <TypedField label="Advanced (JSON): dialog defaults, menu visibility, branch globs, pull request providers, emoji" multiline value={advanced} onSave={saveAdvanced} placeholder={'{ "customBranchGlobPatterns": [] }'} />
      <ErrorText>{wrong}</ErrorText>
    </>
  );
}

function Choice({ label, options, selected, onSelect }: { label: string; options: Options; selected: string; onSelect: (value: string) => void }) {
  return (
    <>
      <Label>{label}</Label>
      <Chips items={options.map(([key, text]) => ({ key, label: text }))} selected={selected} onSelect={onSelect} />
    </>
  );
}
