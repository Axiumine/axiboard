// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The last step: a first project, made as New project makes one (a name, its folders, how to work in them), or none.
import { useContext, type ReactNode } from 'react';
import type { Navigation, ViewProps } from '../../ui/contract';
import { useShell } from '../../ui/hooks';
import { List, type ListRow } from '../../ui/kit';
import { PreferencesContext } from '../../ui/preferences';
import { newProject } from '../sessions/new-project';
import { StepPage } from './step-page';

interface Choice {
  readonly id: 'create' | 'none';
  readonly row: ListRow;
}

const CHOICES: readonly Choice[] = [
  { id: 'create', row: { title: 'New project…', detail: 'A name and the folders it works in. They stay where they are.' } },
  { id: 'none', row: { title: 'Finish without a project' } },
];

export function ProjectStep({ close, focused }: Readonly<{ close: () => void; focused: ViewProps['focused'] }>): ReactNode {
  const { link, dialogs, navigation } = useShell();
  const preferences = useContext(PreferencesContext);
  // Once made, the project takes the place of the steps, which are closed: going back does not lead to them again.
  const instead: Navigation = {
    ...navigation,
    open: (viewId, target) => {
      close();
      navigation.open(viewId, target);
    },
  };
  const open = ({ id }: Choice): void => {
    if (id === 'create') void newProject({ link, dialogs, navigation: instead, preferences, reload: () => undefined });
    else close();
  };
  return (
    <StepPage title="Your first project" text="A project keeps the sessions, the plan and the notes of one piece of work together, on the folders you choose.">
      <List items={CHOICES} keyOf={({ id }) => id} row={({ row }) => row} focused={focused} onOpen={open} />
    </StepPage>
  );
}
