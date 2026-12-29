// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Git settings: this repository's, its remotes, Git's user, and the preferences of the graph for all of them.
import { useState, type ReactNode } from 'react';
import type { ViewProps } from '../../ui/contract';
import { useKeys, useMayLeave } from '../../ui/hooks';
import { Message, State } from '../../ui/state';
import { Tabs } from '../../ui/tabs';
import { useRepositories } from './repos';
import { RemotesTab } from './remotes-tab';
import { GlobalTab, RepositoryTab, UserTab } from './settings-tabs';
import { useVcs } from './vcs';

const TABS = [
  { id: 'repository', title: 'This Repository' },
  { id: 'remotes', title: 'Remotes' },
  { id: 'user', title: 'User Details' },
  { id: 'global', title: 'Global Preferences' },
];

function Tab({ tab, id, folder, focused }: Readonly<{ tab: string; id: string; folder: string; focused: boolean }>): ReactNode {
  const props = { id, folder, focused };
  if (tab === 'global') return <GlobalTab focused={focused} />;
  if (tab === 'remotes') return <RemotesTab {...props} />;
  return tab === 'user' ? <UserTab {...props} /> : <RepositoryTab {...props} />;
}

export function SettingsView({ target, focused }: ViewProps): ReactNode {
  const projectId = target.projectId ?? '';
  const versions = useVcs(projectId);
  const { info, repos } = useRepositories(versions, target.folder);
  const [tab, setTab] = useState('repository');
  const mayLeave = useMayLeave();
  const show = (next: string): void => mayLeave(() => setTab(next));
  const folder = repos.find((repo) => repo.git)?.path;
  const step = (by: number): void => {
    const at = TABS.findIndex((one) => one.id === tab);
    show(TABS[(at + by + TABS.length) % TABS.length]?.id ?? tab);
  };
  useKeys(focused, [
    // Not the arrows: in a field they move by words.
    { key: 'ctrl+n', label: 'next tab', run: () => step(1) },
    { key: 'ctrl+p', run: () => step(-1) },
  ]);
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      {versions.vcs === 'hg' ? (
        <Message text="These are Git's settings: this project uses Mercurial, which has none of them." />
      ) : (
        <>
          <Tabs tabs={TABS} active={tab} onChange={show} />
          <State of={info} empty="No Git repository here." isEmpty={() => !folder}>
            {() => (
              <>
                <Message text={folder ?? ''} />
                <Tab key={`${tab}\n${folder}`} tab={tab} id={versions.id} folder={folder ?? ''} focused={focused} />
              </>
            )}
          </State>
        </>
      )}
    </box>
  );
}
