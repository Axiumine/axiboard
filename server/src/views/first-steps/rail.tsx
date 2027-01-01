// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The list of the steps, each with how it is now. A click or its digit goes to it.
import type { ReactNode } from 'react';
import { useTheme } from '../../ui/kit';
import { STEPS, markOf, type Place, type StepId, type StepState } from './model';

const NAME = 14;

interface RailProps {
  readonly place: Place;
  readonly states: Readonly<Record<StepId, StepState>>;
  readonly go: (id: StepId) => void;
}

export function Rail({ place, states, go }: RailProps): ReactNode {
  const theme = useTheme();
  return (
    <box flexDirection="column" flexShrink={0}>
      <box paddingLeft={1} flexShrink={0}>
        <text fg={theme.text}>
          <b>Set up Axiboard</b>
        </text>
      </box>
      {STEPS.map(({ id, name }, at) => (
        <box key={id} height={1} flexShrink={0} flexDirection="row" paddingLeft={1} overflow="hidden" onMouseDown={() => go(id)}>
          <text flexShrink={0} wrapMode="none" fg={id === place.now ? theme.accent : theme.text}>
            {`${id === place.now ? '›' : ' '} ${markOf(id, states[id], place)} ${at + 1} ${name.padEnd(NAME)}`}
          </text>
          <text flexShrink={1} wrapMode="none" truncate fg={theme.muted}>
            {states[id].line}
          </text>
        </box>
      ))}
    </box>
  );
}
