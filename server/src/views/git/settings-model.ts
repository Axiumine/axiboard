// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git Graph settings as fields of a form, and what the values changed ask the computer to save.
import type { RepoConfig } from '@axiboard/shared/git-graph-options';
import { COMMIT_ORDERS, DISPLAY_SWITCHES, FETCH_SWITCHES, GLOBAL_CHOICES, GLOBAL_COUNTS, GLOBAL_SWITCHES, OPEN_SWITCHES, type Options, type Switch } from '@axiboard/shared/git-graph-settings-fields';
import type { Field, FormValues } from '../../ui/form-model';

export type Preferences = Readonly<Record<string, unknown>>;

const object = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' ? (value as Record<string, unknown>) : {});
const words = (value: unknown): string => (typeof value === 'string' || typeof value === 'number' ? String(value) : '');

const switches = (list: readonly Switch[], saved: Readonly<Record<string, unknown>>): Field[] => list.map(([id, label, byDefault]) => ({ kind: 'switch', id, label, value: typeof saved[id] === 'boolean' ? saved[id] === true : byDefault }));

const choice = (id: string, label: string, { options, value }: { options: Options; value: unknown }): Field => ({ kind: 'choice', id, label, value: words(value) || (options[0]?.[0] ?? ''), choices: options.map(([key, title]) => ({ id: key, title })) });

const text = (id: string, label: string, value: string): Field => ({ kind: 'text', id, label, value });

const AVATARS: Options = [
  ['inherit', 'Inherit Global Preference'],
  ['on', 'On'],
  ['off', 'Off'],
];

const avatarsOf = (value: unknown): string => (value === true ? 'on' : value === false ? 'off' : 'inherit');

export function repoFields(config: RepoConfig): Field[] {
  const linking = config.issueLinking ?? {};
  return [
    text('customDisplayName', 'Custom display name', config.customDisplayName ?? ''),
    text('issueRegex', 'Issue pattern (regular expression)', linking.regex ?? ''),
    text('issueUrl', 'Issue URL ($1 is the number)', linking.url ?? ''),
    { kind: 'switch', id: 'issueGlobally', label: 'Use the issue link for all repositories', value: linking.useGlobally === true },
    ...switches(DISPLAY_SWITCHES, config),
    choice('commitsOrder', 'Commit order', { options: COMMIT_ORDERS, value: config.commitsOrder }),
    ...switches(OPEN_SWITCHES, config),
    text('branches', 'Show specific branches (comma-separated)', (config.onLoadShowSpecificBranches ?? []).join(', ')),
    ...switches(FETCH_SWITCHES, config),
    choice('fetchAvatars', 'Fetch avatars for this repository', { options: AVATARS, value: avatarsOf(config.fetchAvatars) }),
  ];
}

const changed = (fields: readonly Field[], values: FormValues): Field[] => fields.filter((field) => values[field.id] !== undefined && values[field.id] !== field.value);

const ISSUE_KEYS: Readonly<Record<string, string>> = { issueRegex: 'regex', issueUrl: 'url', issueGlobally: 'useGlobally' };

const names = (value: unknown, by: string): string[] =>
  words(value)
    .split(by)
    .map((name) => name.trim())
    .filter(Boolean);

/** What one changed field of a repository saves. */
const REPO_VALUES: Readonly<Record<string, (value: unknown) => RepoConfig>> = {
  customDisplayName: (value) => ({ customDisplayName: words(value).trim() || null }),
  fetchAvatars: (value) => ({ fetchAvatars: value === 'inherit' ? null : value === 'on' }),
  branches: (value) => ({ onLoadShowSpecificBranches: names(value, ',') }),
};

/** Issue linking is kept only once it says what to find or where it leads. */
function linkingOf(config: RepoConfig, issues: Record<string, unknown>): RepoConfig {
  if (!Object.keys(issues).length) return {};
  const next = { ...config.issueLinking, ...issues } as NonNullable<RepoConfig['issueLinking']>;
  return { issueLinking: next.regex || next.url ? next : null };
}

export function repoPatch(config: RepoConfig, values: FormValues): RepoConfig {
  const patch: RepoConfig = {};
  const issues: Record<string, unknown> = {};
  for (const field of changed(repoFields(config), values)) {
    const value = values[field.id];
    const issue = ISSUE_KEYS[field.id];
    if (issue) issues[issue] = value;
    else Object.assign(patch, REPO_VALUES[field.id]?.(value) ?? { [field.id]: value });
  }
  return { ...patch, ...linkingOf(config, issues) };
}

const COLUMNS = ['date', 'author', 'commit'];
const LOCATIONS: Options = [
  ['inline', 'Inline'],
  ['docked', 'Docked to Bottom'],
];

export function globalFields(prefs: Preferences): Field[] {
  const columns = object(prefs['columnVisibility']);
  const details = object(prefs['commitDetailsView']);
  const colours = Array.isArray(prefs['graphColours']) ? (prefs['graphColours'] as string[]).join('\n') : '';
  return [
    ...GLOBAL_CHOICES.map(([id, label, options]) => choice(id, label, { options, value: prefs[id] })),
    { kind: 'text', id: 'graphColours', label: 'Lane colours (one hex colour per line)', value: colours, multiline: true },
    ...COLUMNS.map((name): Field => ({ kind: 'switch', id: `column.${name}`, label: `Column: ${name}`, value: columns[name] !== false })),
    choice('location', 'Commit details location', { options: LOCATIONS, value: details['location'] }),
    { kind: 'switch', id: 'autoCenter', label: 'Auto-center when opened', value: details['autoCenter'] !== false },
    ...switches(GLOBAL_SWITCHES, prefs),
    ...GLOBAL_COUNTS.map(([id, label, fallback]) => text(id, label, words(prefs[id] ?? fallback))),
    { kind: 'text', id: 'advanced', label: 'Advanced (JSON): dialog defaults, menu visibility, branch globs, providers, emoji', value: '', multiline: true, placeholder: '{ "customBranchGlobPatterns": [] }' },
  ];
}

/** What one changed field of the global preferences saves; `prefs` for what is saved inside another setting. */
function globalValue(prefs: Preferences, id: string, value: unknown): Preferences {
  if (id.startsWith('column.')) return { columnVisibility: { ...object(prefs['columnVisibility']), [id.slice(7)]: value } };
  if (id === 'location' || id === 'autoCenter') return { commitDetailsView: { ...object(prefs['commitDetailsView']), [id]: value } };
  if (id === 'graphColours') return names(value, '\n').length ? { graphColours: names(value, '\n') } : {};
  const count = GLOBAL_COUNTS.find(([key]) => key === id);
  if (count) return { [id]: Math.max(1, Number(value) || count[2]) };
  return { [id]: value };
}

/** Throws when the advanced JSON cannot be read. */
export function globalPatch(prefs: Preferences, values: FormValues): Preferences {
  const patch: Record<string, unknown> = {};
  for (const field of changed(globalFields(prefs), values)) {
    const value = values[field.id];
    const next = field.id === 'advanced' ? object(JSON.parse(words(value).trim() || '{}')) : globalValue({ ...prefs, ...patch }, field.id, value);
    Object.assign(patch, next);
  }
  return patch;
}
