// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "See the exact text": what a new session of an agent is told in the project picked, as the computer writes it.
import { useState, type ReactNode } from 'react';
import { useKeys, useLoaded, useShell, type Loaded } from '../../ui/hooks';
import { State } from '../../ui/kit';
import { useLiveSessions } from '../../ui/live-sessions';
import { ask, CHANGES } from './data';
import { Detail } from './detail';

export interface Received {
  readonly text: string;
  readonly memoryUsed: number;
  readonly memoryBudget: number;
}

export interface ContextAsked {
  readonly loaded: Loaded<Received>;
  /** The name of the project it is read for, or "No project". */
  readonly project: string;
  /** Its whole text is on screen. */
  readonly shown: boolean;
  /** Asks in which project, then shows the whole text. */
  readonly see: () => void;
  readonly close: () => void;
}

export function useContextText(id: string): ContextAsked {
  const { dialogs } = useShell();
  const { projects } = useLiveSessions();
  const [picked, setPicked] = useState('');
  const [shown, setShown] = useState(false);
  const loaded = useLoaded(`agent-context:${id}:${picked}`, (link) => ask(link, 'get-agent-context', id, picked || null), CHANGES);
  const open = projects.filter((project) => project.status !== 'done');
  const see = async (): Promise<void> => {
    const where = await dialogs.pick({ title: 'In which project?', choices: [{ id: '', title: 'No project' }, ...open.map((project) => ({ id: project.id, title: project.name }))] });
    if (where === null) return;
    setPicked(where);
    setShown(true);
  };
  const project = open.find((one) => one.id === picked)?.name ?? 'No project';
  return { loaded, project, shown, see: () => void see(), close: () => setShown(false) };
}

export function ContextText({ context, focused }: Readonly<{ context: ContextAsked; focused: boolean }>): ReactNode {
  useKeys(focused, [{ key: 'escape', label: 'back', run: context.close }]);
  return <State of={context.loaded}>{({ text, memoryUsed, memoryBudget }) => <Detail title={`What it receives in ${context.project} · ${text.length} characters · memory ${memoryUsed} of ${memoryBudget}`} text={text} focused={focused} />}</State>;
}
