// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Pull Request Creation, among a repository's settings: the provider, the two remotes and the destination branch the
// History's "Create Pull Request" makes its address from. The fields and words are the desktop's dialog's.
import type { RepoConfig } from '@axiboard/shared/git-graph-options';
import { isList, isRecord } from '@axiboard/shared/is-record';
import { textOf } from '@axiboard/shared/text-of';
import type { Field, FormValues } from '../../ui/form-model';
import { choiceField } from './action-dialog';

/** A custom provider of the global preferences (customPullRequestProviders). */
interface Custom {
  readonly name: string;
  readonly templateUrl: string;
}

export interface PrOffered {
  readonly remotes: readonly string[];
  readonly providers: readonly Custom[];
  /** The checked-out branch, where the destination starts; '' for a detached HEAD. */
  readonly branch: string;
}

export const NOTHING_OFFERED: PrOffered = { remotes: [], providers: [], branch: '' };

const isCustom = (value: unknown): value is Custom => isRecord(value) && typeof value['name'] === 'string' && typeof value['templateUrl'] === 'string';

export function offeredTo(remotes: readonly string[], preferences: Readonly<Record<string, unknown>>, branch = ''): PrOffered {
  const saved = preferences['customPullRequestProviders'];
  return { remotes, providers: isList(saved) ? saved.filter(isCustom) : [], branch };
}

const KINDS = [
  ['', 'Not configured'],
  ['github', 'GitHub'],
  ['gitlab', 'GitLab'],
  ['bitbucket', 'Bitbucket'],
  ['custom', 'Custom'],
] as const;

type Written = Record<'prKind' | 'prCustom' | 'prSource' | 'prDest' | 'prBranch', string>;

const saved = (config: RepoConfig): Readonly<Record<string, unknown>> => (isRecord(config['pullRequestProvider']) ? config['pullRequestProvider'] : {});

const word = (value: unknown): string => (typeof value === 'string' ? value : '');

/** One of the repository's remotes; the saved one stays offered when the repository no longer has it. */
function remoteField(id: string, label: string, value: string, { remotes }: PrOffered): Field {
  const chosen = value || (remotes[0] ?? '');
  const names = chosen && !remotes.includes(chosen) ? [chosen, ...remotes] : remotes;
  const choices = names.length ? names.map((name) => [name, name] as const) : [['', 'No remote'] as const];
  return choiceField(id, label, chosen, choices);
}

export function prFields(config: RepoConfig, offered: PrOffered): Field[] {
  const now = saved(config);
  const customs = [['', 'Select a custom provider…'] as const, ...offered.providers.map(({ name }) => [name, name] as const)];
  return [
    choiceField('prKind', 'Pull Request Creation', word(now['kind']), KINDS),
    choiceField('prCustom', 'Custom Provider (for Custom)', word(now['name']), customs),
    remoteField('prSource', 'Source Remote', word(now['sourceRemote']), offered),
    remoteField('prDest', 'Destination Remote', word(now['destRemote']), offered),
    { kind: 'text', id: 'prBranch', label: 'Destination Branch', value: word(now['destBranch']) || offered.branch || 'main' },
  ];
}

/** The five values, as written or as they were; null when none was changed. */
function written(config: RepoConfig, values: FormValues, offered: PrOffered): Written | null {
  const fields = prFields(config, offered);
  const changed = fields.some((field) => values[field.id] !== undefined && values[field.id] !== field.value);
  if (!changed) return null;
  const now = new Map(fields.map((field) => [field.id, textOf(values[field.id] ?? field.value).trim()]));
  const of = (id: keyof Written): string => textOf(now.get(id));
  return { prKind: of('prKind'), prCustom: of('prCustom'), prSource: of('prSource'), prDest: of('prDest'), prBranch: of('prBranch') };
}

const customOf = (name: string, { providers }: PrOffered): Custom | undefined => providers.find((provider) => provider.name === name);

/** Why what is written cannot be saved, in the desktop's words; '' when it can. */
export function prProblem(config: RepoConfig, values: FormValues, offered: PrOffered): string {
  const now = written(config, values, offered);
  if (!now || !now['prKind']) return '';
  if (!now['prBranch']) return 'Destination Branch is required.';
  if (now['prKind'] === 'custom' && !customOf(textOf(now['prCustom']), offered)) return 'Select a custom provider (configured under Custom Pull Request Providers).';
  return '';
}

/** What to save of it; nothing when nothing changed, null to take the provider away. */
export function prPatch(config: RepoConfig, values: FormValues, offered: PrOffered): RepoConfig {
  const now = written(config, values, offered);
  if (!now) return {};
  const { prKind: kind, prCustom, prSource: sourceRemote, prDest: destRemote, prBranch: destBranch } = now;
  if (!kind) return { pullRequestProvider: null };
  const custom = kind === 'custom' ? customOf(textOf(prCustom), offered) : undefined;
  return { pullRequestProvider: { kind, sourceRemote, destRemote, destBranch, ...custom } };
}
