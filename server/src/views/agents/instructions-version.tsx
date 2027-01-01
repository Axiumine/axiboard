// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One version of the instructions: read whole, compared with the one in use, and put back after a yes.
import type { AgentRevision } from '@axiboard/shared/agent-profile';
import { useState, type ReactNode } from 'react';
import { attempt } from '../../ui/attempt';
import type { KeyBinding } from '../../ui/contract';
import { useKeys, useShell } from '../../ui/hooks';
import { Message } from '../../ui/kit';
import { ask } from './data';
import { Detail } from './detail';
import { backFromDiff, Difference } from './difference';
import { ageOf } from './reads';
import type { TabProps } from './tab-props';

export interface VersionProps extends Pick<TabProps, 'agent' | 'focused' | 'reload' | 'onDiff'> {
  readonly version: AgentRevision;
  readonly close: () => void;
}

function useRestore({ agent, version, reload, close }: VersionProps): () => void {
  const { link, dialogs } = useShell();
  const restore = async (): Promise<void> => {
    const yes = await dialogs.confirm({ title: `Restore revision ${version.revision}?`, text: 'It becomes a new revision, used by the sessions started from then on.', yes: 'Restore' });
    if (!yes) return;
    const done = await attempt(dialogs, () => ask(link, 'restore-agent-revision', agent.id, version.revision));
    if (!done) return;
    reload();
    close();
  };
  return () => void restore();
}

function Compared({ agent, version, focused, onDiff, close }: Readonly<Omit<VersionProps, 'reload'>>): ReactNode {
  useKeys(focused, [backFromDiff(close)]);
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text={`From version ${version.revision} to version ${agent.revision}, the one in use`} tone="accent" />
      <Difference path="instructions.md" before={version.instructions} after={agent.instructions} focused={focused} onDiff={onDiff} />
    </box>
  );
}

export function Version(props: VersionProps): ReactNode {
  const { agent, version, focused, close } = props;
  const [compared, setCompared] = useState(false);
  const restore = useRestore(props);
  if (compared) return <Compared {...props} close={() => setCompared(false)} />;
  const current = version.revision === agent.revision;
  const keys: KeyBinding[] = current
    ? []
    : [
        { key: 'c', label: 'compare', run: () => setCompared(true) },
        { key: 'r', label: 'restore', run: restore },
      ];
  const title = [`Version ${version.revision}`, ageOf(version.at), current ? 'current' : ''].filter(Boolean).join(' · ');
  return <Detail title={title} text={version.instructions || '*Empty.*'} focused={focused} close={close} keys={keys} />;
}
