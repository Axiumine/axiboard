// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git Graph settings as fields of a form, and what the values changed ask the computer to save.
import type { RepoConfig } from '@axiboard/shared/git-graph-options';
import { isList, isRecord } from '@axiboard/shared/is-record';
import { textOf } from '@axiboard/shared/text-of';
import { COMMIT_ORDERS, DISPLAY_SWITCHES, FETCH_SWITCHES, GLOBAL_CHOICES, GLOBAL_COUNTS, GLOBAL_SWITCHES, OPEN_SWITCHES, type Options, type Switch } from '@axiboard/shared/git-graph-settings-fields';
import type { Field, FormValues } from '../../ui/form-model';
import { NOTHING_OFFERED, prFields, prPatch, type PrOffered } from './pr-settings';

export type Preferences = Readonly<Record<string, unknown>>;

const object = (value: unknown): Readonly<Record<string, unknown>> => (isRecord(value) ? value : {});
const words = (value: unknown): string => (typeof value === 'string' || typeof value === 'number' ? String(value) : '');

const switches = (list: readonly Switch[], saved: Readonly<Record<string, unknown>>): Field[] =>
  list.map(([id, label, byDefault]) => {
    const value = saved[id];
    return { kind: 'switch', id, label, value: typeof value === 'boolean' ? value : byDefault };
  });

const choice = (id: string, label: string, { options, value }: { options: Options; value: unknown }): Field => ({ kind: 'choice', id, label, value: words(value) || (options[0]?.[0] ?? ''), choices: options.map(([key, title]) => ({ id: key, title })) });

const text = (id: string, label: string, value: string): Field => ({ kind: 'text', id, label, value });

const AVATARS: Options = [
  ['inherit', 'Inherit Global Preference'],
  ['on', 'On'],
  ['off', 'Off'],
];

function avatarsOf(value: unknown): string {
  if (value === true) return 'on';
  return value === false ? 'off' : 'inherit';
}

export function repoFields(config: RepoConfig, offered: PrOffered = NOTHING_OFFERED): Field[] {
  const linking = config.issueLinking ?? {};
  return [
    text('customDisplayName', 'Custom display name', config.customDisplayName ?? ''),
    text('issueRegex', 'Issue pattern (regular expression)', linking.regex ?? ''),
    text('issueUrl', 'Issue URL ($1 is the number)', linking.url ?? ''),
    { kind: 'switch', id: 'issueGlobally', label: 'Use the issue link for all repositories', value: linking.useGlobally === true },
    ...prFields(config, offered),
    ...switches(DISPLAY_SWITCHES, config),
    choice('commitsOrder', 'Commit order', { options: COMMIT_ORDERS, value: config.commitsOrder }),
    ...switches(OPEN_SWITCHES, config),
    text('branches', 'Show specific branches (comma-separated)', (config.onLoadShowSpecificBranches ?? []).join(', ')),
    ...switches(FETCH_SWITCHES, config),
    choice('fetchAvatars', 'Fetch avatars for this repository', { options: AVATARS, value: avatarsOf(config.fetchAvatars) }),
  ];
}

const changed = (fields: readonly Field[], values: FormValues): Field[] => fields.filter((field) => values[field.id] !== undefined && values[field.id] !== field.value);

type Linking = NonNullable<RepoConfig['issueLinking']>;

/** What each field of issue linking sets. */
const ISSUE_VALUES: Readonly<Record<string, (value: unknown) => Linking>> = {
  issueRegex: (value) => ({ regex: textOf(value) }),
  issueUrl: (value) => ({ url: textOf(value) }),
  issueGlobally: (value) => ({ useGlobally: value === true }),
};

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
function linkingOf(config: RepoConfig, issues: Linking): RepoConfig {
  if (!Object.keys(issues).length) return {};
  const next = { ...config.issueLinking, ...issues };
  return { issueLinking: next.regex || next.url ? next : null };
}

/** The fields of Pull Request Creation are saved together. */
const ownOf = (field: Field): boolean => !field.id.startsWith('pr');

export function repoPatch(config: RepoConfig, values: FormValues, offered: PrOffered = NOTHING_OFFERED): RepoConfig {
  const patch: RepoConfig = {};
  const issues: Linking = {};
  for (const field of changed(repoFields(config, offered).filter(ownOf), values)) {
    const value = values[field.id];
    const issue = ISSUE_VALUES[field.id];
    if (issue) Object.assign(issues, issue(value));
    else Object.assign(patch, REPO_VALUES[field.id]?.(value) ?? { [field.id]: value });
  }
  return { ...patch, ...linkingOf(config, issues), ...prPatch(config, values, offered) };
}

const COLUMNS = ['date', 'author', 'commit'];
const LOCATIONS: Options = [
  ['inline', 'Inline'],
  ['docked', 'Docked to Bottom'],
];

export function globalFields(prefs: Preferences): Field[] {
  const columns = object(prefs['columnVisibility']);
  const details = object(prefs['commitDetailsView']);
  const saved = prefs['graphColours'];
  const colours = isList(saved) ? saved.map(textOf).join('\n') : '';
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
