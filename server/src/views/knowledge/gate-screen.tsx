// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What shows in place of a view of the graph while something is missing: the program, a folder, its graph.
import type { ReactNode } from 'react';
import { useKeys, useShell } from '../../ui/hooks';
import { plainText } from '../../ui/plain-text';
import { Message } from '../../ui/state';
import { indexAll, indexFolder } from './actions';
import type { Gate } from './gate';
import { restart } from './program';
import { wrap } from './section-list';
import type { TabProps } from './tab-props';
import { useRun } from './use-actions';

type GateProps = Omit<TabProps, 'folder' | 'pick'>;

function Said({ lines, tone }: Readonly<{ lines: readonly string[]; tone?: 'danger' }>): ReactNode {
  return lines.flatMap((text) => wrap(plainText(text))).map((line, i) => <Message key={i} text={line} {...(tone ? { tone } : {})} />);
}

function Trouble({ gate, focused }: Readonly<{ gate: Extract<Gate, { kind: 'program' }>; focused: boolean }>): ReactNode {
  const { navigation } = useShell();
  useKeys(focused, [{ key: 'p', label: 'the program', run: () => navigation.open('knowledge.program', {}) }]);
  return <Said lines={[gate.title, gate.text, 'Press p to install or choose it.']} />;
}

function Halted({ text, focused, reload }: Readonly<{ text: string; focused: boolean; reload: () => void }>): ReactNode {
  const { link } = useShell();
  const run = useRun();
  useKeys(focused, [{ key: 'r', label: 'start it again', run: () => run(() => restart(link).then(reload)) }]);
  return <Said lines={[text]} tone="danger" />;
}

function NotIndexed({ gate, projectId, status, focused, reload }: GateProps & { gate: Extract<Gate, { kind: 'not-indexed' }> }): ReactNode {
  const { link } = useShell();
  const run = useRun();
  const { mode } = status.settings;
  useKeys(focused, [
    { key: 'i', label: 'index', run: () => run(() => indexFolder(link, { projectId, folder: gate.folder.path }, mode).then(reload)) },
    { key: 'shift+i', label: 'index every folder', run: () => run(() => indexAll(link, projectId, mode).then(reload)) },
  ]);
  return (
    <>
      <Said lines={[gate.title, gate.text]} />
      {gate.failed ? <Said lines={[gate.failed]} tone="danger" /> : null}
    </>
  );
}

export function GateScreen({ gate, ...props }: GateProps & { gate: Exclude<Gate, { kind: 'ready' }> }): ReactNode {
  if (gate.kind === 'program') return <Trouble gate={gate} focused={props.focused} />;
  if (gate.kind === 'halted') return <Halted text={gate.text} focused={props.focused} reload={props.reload} />;
  if (gate.kind === 'not-indexed') return <NotIndexed gate={gate} {...props} />;
  return <Said lines={gate.kind === 'indexing' ? [gate.text, gate.note] : [gate.text]} />;
}
