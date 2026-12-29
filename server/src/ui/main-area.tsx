// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The main area: the tabs of where the interface is, and the view on screen.
import { createElement, type ReactNode } from 'react';
import type { ViewDefinition } from './contract';
import type { Place } from './navigation';
import { Message } from './state';
import { Tabs } from './tabs';
import { ViewBoundary } from './view-boundary';

export interface MainAreaProps {
  readonly tabs: readonly ViewDefinition[];
  readonly place: Place;
  readonly view: ViewDefinition | undefined;
  readonly focused: boolean;
  readonly zoomed: boolean;
  /** Not on screen, but kept: what it holds is not lost. */
  readonly hidden: boolean;
  readonly onTab: (viewId: string) => void;
  readonly onFocus: () => void;
}

const keyOf = ({ viewId, target, drawnAs }: Place): string => [viewId, target.projectId, target.folder, drawnAs ?? target.sessionId].join('\n');

export function MainArea({ tabs, place, view, focused, zoomed, hidden, onTab, onFocus }: MainAreaProps): ReactNode {
  const View = view?.component;
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1} visible={!hidden}>
      {zoomed || !tabs.length ? null : <Tabs tabs={tabs} active={place.viewId} onChange={onTab} />}
      <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1} onMouseDown={onFocus}>
        {View ? (
          <ViewBoundary key={keyOf(place)} focused={focused}>
            {createElement(View, { target: place.target, focused })}
          </ViewBoundary>
        ) : (
          <Message text="Choose a project or a session on the left." />
        )}
      </box>
    </box>
  );
}
