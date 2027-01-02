// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The head of a list open over the page: its name, and the button that brings the whole sidebar back.
import type { ReactElement } from 'react';
import { ExpandIcon } from '../../app/shell/ExpandIcon';
import { mountIsland } from '../../app/mount';
import type { ObservableValue } from '../../state/observable';
import { useValue } from '../../state/useStore';

interface HeadProps {
  listOver: ObservableValue<{ name: string } | null>;
  onWhole: () => void;
}

function ListHead({ listOver, onWhole }: Readonly<HeadProps>): ReactElement {
  const name = useValue(listOver)?.name ?? '';
  return (
    <div id="sidebar-list-head" role="group" aria-label={name} tabIndex={-1}>
      <span>{name}</span>
      <button type="button" title="Show the whole sidebar" aria-label="Show the whole sidebar" onClick={onWhole}>
        <ExpandIcon />
      </button>
    </div>
  );
}

/** Puts it in the sidebar, over what the lists have in common, the first time that one opens. */
export function mountListHead(sidebar: HTMLElement, props: HeadProps): void {
  if (sidebar.querySelector('#sidebar-list-head-host')) return;
  const host = document.createElement('div');
  host.id = 'sidebar-list-head-host';
  sidebar.querySelector('#sidebar-header')?.after(host);
  mountIsland(host, <ListHead {...props} />, { sync: true });
}
