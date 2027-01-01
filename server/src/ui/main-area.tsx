// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The main area: the tabs of where the interface is, the header of the view on screen, and the view.
import { createElement, type ReactNode } from 'react';
import { ProjectHeader } from '../views/projects/header';
import type { ViewDefinition, ViewTarget } from './contract';
import type { LiveSessions } from './live-sessions';
import { keyOf, type Place } from './navigation';
import { Message } from './state';
import { useBadged } from './tab-badges';
import { Tabs } from './tabs';
import { titleAt } from './tabs-model';
import { ViewBoundary } from './view-boundary';

export interface MainAreaProps {
  readonly tabs: readonly ViewDefinition[];
  /** Where the interface is: the view is drawn anew when this changes. */
  readonly place: Place;
  /** What the view is given (use-places.ts). */
  readonly target: ViewTarget;
  readonly view: ViewDefinition | undefined;
  /** What the shell has read of the projects and the sessions, for the view's header. */
  readonly data: LiveSessions;
  readonly focused: boolean;
  readonly zoomed: boolean;
  /** Not on screen, but kept: what it holds is not lost. */
  readonly hidden: boolean;
  readonly onTab: (viewId: string) => void;
  readonly onFocus: () => void;
}

/** A view of a project stands under the project's header, as on the desktop. */
function headerOf(view: ViewDefinition | undefined, target: ViewTarget): ViewDefinition['header'] {
  return view?.header ?? (view?.scope === 'project' && target.projectId ? ProjectHeader : undefined);
}

export function MainArea({ tabs, place, target, view, data, focused, zoomed, hidden, onTab, onFocus }: MainAreaProps): ReactNode {
  const View = view?.component;
  const Header = headerOf(view, target);
  const badged = useBadged(tabs.map((tab) => ({ id: tab.id, title: titleAt(tab, target) })));
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1} visible={!hidden}>
      {zoomed || !tabs.length ? null : <Tabs tabs={badged} active={place.viewId} onChange={onTab} />}
      {Header ? createElement(Header, { target, data }) : null}
      <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1} onMouseDown={onFocus}>
        {View ? (
          <ViewBoundary key={keyOf(place)} focused={focused}>
            {createElement(View, { target, focused })}
          </ViewBoundary>
        ) : (
          <Message text="Choose a project or a session on the left." />
        )}
      </box>
    </box>
  );
}
