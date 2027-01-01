// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Git settings: this repository's, its remotes, Git's user, and the preferences of the graph for all of them.
import { Fragment, useState, type ReactNode } from 'react';
import type { ViewProps } from '../../ui/contract';
import { useKeys, useMayLeave } from '../../ui/hooks';
import { Message, State } from '../../ui/state';
import { Tabs } from '../../ui/tabs';
import { useRepositories } from './repos';
import { RemotesTab } from './remotes-tab';
import { GlobalTab, RepositoryTab, UserTab, type TabProps } from './settings-tabs';
import { useVcs } from './vcs';
import { projectOf } from '../../ui/target';

const TABS = [
  { id: 'repository', title: 'This Repository' },
  { id: 'remotes', title: 'Remotes' },
  { id: 'user', title: 'User Details' },
  { id: 'global', title: 'Global Preferences' },
];

function Tab({ tab, ...props }: Readonly<TabProps & { tab: string }>): ReactNode {
  const { focused } = props;
  if (tab === 'global') return <GlobalTab focused={focused} />;
  if (tab === 'remotes') return <RemotesTab {...props} />;
  return tab === 'user' ? <UserTab {...props} /> : <RepositoryTab {...props} />;
}

export function SettingsView({ target, focused }: ViewProps): ReactNode {
  const projectId = projectOf(target);
  const versions = useVcs(projectId);
  const { info, repos } = useRepositories(versions, target.folder);
  const [tab, setTab] = useState('repository');
  const mayLeave = useMayLeave();
  const show = (next: string): void => mayLeave(() => setTab(next));
  /** The repository the settings are of: none, or the first that is Git's. */
  const gits = repos.filter((repo) => repo.git).slice(0, 1);
  const step = (by: number): void => {
    const at = TABS.findIndex((one) => one.id === tab);
    const next = (at + by + TABS.length) % TABS.length;
    for (const one of TABS.slice(next, next + 1)) show(one.id);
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
          <State of={info} empty="No Git repository here." isEmpty={() => gits.length === 0}>
            {() =>
              gits.map(({ path, branch }) => (
                <Fragment key={path}>
                  <Message text={path} />
                  <Tab
                    key={`${tab}
${path}`}
                    tab={tab}
                    id={versions.id}
                    folder={path}
                    branch={branch}
                    focused={focused}
                  />
                </Fragment>
              ))
            }
          </State>
        </>
      )}
    </box>
  );
}
