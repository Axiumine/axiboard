// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How a repository's "Create Pull Request" opens the page of a new one: the service, the remotes and the branch it goes to.
import { Chips, Hint, Label, SelectRow } from '@/components/form';
import type { Preferences, Remote } from '@/git/graph-settings';
import { PROVIDERS, type PullRequestProvider } from '@axiboard/shared/git-forge-links';
import { isList, isRecord } from '@axiboard/shared/is-record';
import { TypedField } from './TypedField';

type Props = {
  saved: PullRequestProvider | null | undefined;
  remotes: readonly Remote[];
  preferences: Preferences | undefined;
  onSave: (next: PullRequestProvider | null) => void;
};

/** The services the user gave an address of their own, in the preferences of all repositories. */
const customOf = (preferences: Preferences | undefined): { name: string; templateUrl: string }[] => {
  const all = preferences?.['customPullRequestProviders'];
  return isList(all) ? all.filter(isRecord).map(({ name, templateUrl }) => ({ name: String(name), templateUrl: String(templateUrl) })) : [];
};

export function PullRequestCreation({ saved, remotes, preferences, onSave }: Props) {
  const customs = customOf(preferences);
  const first = remotes[0]?.name;
  const choose = (kind: string) => {
    if (kind === 'none') onSave(null);
    else onSave({ sourceRemote: first, destRemote: first, destBranch: 'main', ...saved, kind, ...(kind === 'custom' ? customs[0] : { name: undefined, templateUrl: undefined }) });
  };
  const names = remotes.map(({ name }) => ({ key: name, label: name }));
  return (
    <>
      <Label>Pull Request Creation</Label>
      <Chips items={[{ key: 'none', label: 'Not configured' }, ...PROVIDERS.map(({ value, label }) => ({ key: value, label }))]} selected={saved?.kind ?? 'none'} onSelect={choose} />
      {saved?.kind === 'custom' && customs.length ? <SelectRow title="Custom Provider" choices={customs.map(({ name }) => ({ key: name, label: name }))} selected={saved.name ?? ''} onSelect={(name) => onSave({ ...saved, ...customs.find((one) => one.name === name) })} /> : null}
      {saved?.kind === 'custom' && !customs.length ? <Hint>No custom provider yet: add one as customPullRequestProviders, in the advanced preferences of all repositories.</Hint> : null}
      {saved && names.length > 1 ? (
        <>
          <Label>Source Remote</Label>
          <Chips items={names} selected={saved.sourceRemote ?? null} onSelect={(sourceRemote) => onSave({ ...saved, sourceRemote })} />
          <Label>Destination Remote</Label>
          <Chips items={names} selected={saved.destRemote ?? null} onSelect={(destRemote) => onSave({ ...saved, destRemote })} />
        </>
      ) : null}
      {saved ? <TypedField label="Destination Branch" value={saved.destBranch ?? ''} placeholder="main" onSave={(branch) => onSave({ ...saved, destBranch: branch.trim() || 'main' })} /> : null}
    </>
  );
}
