// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The History's Branches dropdown: the branches and tags of the repositories shown, ticked, searched, sorted, all taken,
// none or inverted, and Show Remote in place. `.` has the menu of the one under the cursor.
import { useRef, useState, type ReactNode } from 'react';
import { escapeIsHeld, useKeys } from '../../ui/hooks';
import { List, type ListRow } from '../../ui/list';
import { plainText } from '../../ui/plain-text';
import { Message } from '../../ui/state';
import { Tabs } from '../../ui/tabs';
import { pickRefs, showRemote, type Picking, type Picks, type RefTab } from './graph-picks';
import { bulk, namedRef, refsLabel, sectionsOf, showsRemote, ticked, type Bulk, type Listing, type Section } from './ref-rows';
import { useRefMenu, type RefMenuKeys } from './use-row-menu';

const TABS = [
  { id: 'branches', title: 'Branches' },
  { id: 'tags', title: 'Tags' },
];

interface Name {
  readonly key: string;
  readonly section: Section;
  readonly name: string;
}

export interface RefFilterProps {
  readonly listing: Listing;
  readonly picks: Picks;
  readonly picking: Picking;
  /** Mercurial has no remote branches to show. */
  readonly hg: boolean;
  readonly label: (folder: string) => string;
  readonly focused: boolean;
  readonly onClose: () => void;
  /** What the entries of a name's menu reach. */
  readonly menu: RefMenuKeys;
}

interface Acting extends RefFilterProps {
  readonly tab: RefTab;
  readonly turnTab: () => void;
  readonly sections: readonly Section[];
  readonly current: () => Name | undefined;
  readonly tick: (name: Name) => void;
  readonly openMenu: (name: Name) => void;
}

function useFilterKeys({ listing, picks, picking, hg, focused, onClose, tab, turnTab, sections, current, tick, openMenu }: Acting): void {
  const take = (which: readonly Section[], act: Bulk): void => void pickRefs(picking, tab, bulk(which, tab, act));
  /** Does something with the name under the cursor. */
  const withName = (act: (name: Name) => void) => (): void => {
    const name = current();
    if (name) act(name);
  };
  // Of the repository under the cursor, with several shown.
  const takeOne = (act: Bulk): (() => void) => withName((name) => take([name.section], act));
  const remote = (): void =>
    void showRemote(
      picking,
      listing.slices.map((slice) => slice.folder),
      !showsRemote(listing),
    );
  const one = [
    { key: 'shift+a', label: 'all here', run: takeOne('all') },
    { key: 'shift+d', label: 'none here', run: takeOne('none') },
  ];
  useKeys(focused, [
    { key: 'space', label: 'tick', run: withName(tick) },
    { key: '.', label: 'actions', run: withName(openMenu) },
    { key: 'a', label: 'all', run: () => take(sections, 'all') },
    { key: 'd', label: 'none', run: () => take(sections, 'none') },
    { key: 'i', label: 'invert', run: () => take(sections, 'invert') },
    { key: 's', label: 'sort', run: picks.turnSort },
    { key: 't', label: tab === 'tags' ? 'branches' : 'tags', run: turnTab },
    ...(sections.length > 1 ? one : []),
    ...(hg ? [] : [{ key: 'r', label: 'show remote', run: remote }]),
    {
      key: 'escape',
      label: 'back',
      run: () => {
        if (!escapeIsHeld()) onClose();
      },
    },
  ]);
}

export function RefFilter(props: RefFilterProps): ReactNode {
  const { listing, picks, picking, hg, label, focused } = props;
  const [tab, setTab] = useState<RefTab>('branches');
  const under = useRef<string | null>(null);
  const sections = sectionsOf(listing, tab, picks.sort);
  const names: Name[] = sections.flatMap((section) => section.names.map((name) => ({ key: `${section.folder}\n${name}`, section, name })));
  const tick = ({ section, name }: Name): void => void pickRefs(picking, tab, [ticked(section, name, !section.selected.has(name))]);
  const turnTab = (): void => setTab(tab === 'tags' ? 'branches' : 'tags');
  const refMenu = useRefMenu(props.menu);
  const openMenu = ({ section, name }: Name): void => refMenu({ folder: section.folder, name, refs: namedRef(listing, { folder: section.folder, name }, tab) });
  useFilterKeys({ ...props, tab, turnTab, sections, tick, openMenu, current: () => names.find((one) => one.key === under.current) });
  const row = ({ section, name }: Name): ListRow => ({ title: `${section.selected.has(name) ? '[x]' : '[ ]'} ${plainText(name)}`, detail: sections.length > 1 ? label(section.folder) : undefined });
  const switched = showsRemote(listing) ? 'on' : 'off';
  const remote = hg ? [] : [`Show Remote: ${switched}`];
  const said = [refsLabel(listing), ...remote, picks.sort === 1 ? 'A→Z' : 'Z→A'].join(' · ');
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Tabs tabs={TABS} active={tab} onChange={(next) => setTab(next === 'tags' ? 'tags' : 'branches')} />
      <Message text={said} tone="info" />
      <List key={tab} items={names} keyOf={(one) => one.key} row={row} textOf={(one) => one.name} focused={focused} filterable onSelect={(one) => (under.current = one.key)} onOpen={tick} openLabel="tick" empty={`No ${tab}.`} />
    </box>
  );
}
