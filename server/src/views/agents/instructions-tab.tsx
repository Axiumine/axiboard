// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Instructions: read, edit, and go back to an earlier revision.
import { useState, type ReactNode } from 'react';
import { useShell } from '../../ui/hooks';
import { attempt } from '../../ui/attempt';
import { ask } from './data';
import { Detail } from './detail';
import { Editor } from './editor';
import type { TabProps } from './tab-props';

const START = 200;

function useHistory({ agent, reload }: TabProps): () => void {
  const { link, dialogs } = useShell();
  const restore = (): Promise<boolean> =>
    attempt(dialogs, async () => {
      const revisions = await ask(link, 'get-agent-revisions', agent.id);
      const picked = await dialogs.pick({
        title: 'Revisions of the instructions',
        choices: revisions.map((one) => ({ id: String(one.revision), title: `Revision ${one.revision} · ${one.by} · ${one.at.slice(0, 16).replace('T', ' ')}`, detail: one.instructions.slice(0, START).replace(/\s+/g, ' ') })),
      });
      const chosen = revisions.find((one) => String(one.revision) === picked);
      if (!chosen || chosen.revision === agent.revision) return;
      const yes = await dialogs.confirm({ title: `Restore revision ${chosen.revision}?`, text: `It becomes a new revision. It starts: ${chosen.instructions.slice(0, START)}`, yes: 'Restore' });
      if (!yes) return;
      await ask(link, 'restore-agent-revision', agent.id, chosen.revision);
      reload();
    });
  return () => void restore();
}

export function InstructionsTab(props: TabProps): ReactNode {
  const { agent, focused, reload } = props;
  const { link, dialogs } = useShell();
  const [editing, setEditing] = useState(false);
  const history = useHistory(props);
  const save = (text: string): Promise<boolean> =>
    attempt(dialogs, async () => {
      await ask(link, 'update-agent-profile', agent.id, { instructions: text });
      dialogs.notice('Saved. It applies to new conversations.');
      reload();
    });
  if (editing) return <Editor title="Instructions" initial={agent.instructions} focused={focused} save={save} close={() => setEditing(false)} />;
  const keys = [
    { key: 'e', label: 'edit', run: () => setEditing(true) },
    { key: 'h', label: 'history', run: history },
  ];
  return <Detail title={`Revision ${agent.revision} · ${agent.instructions.length} characters`} text={agent.instructions || '*No instructions yet. e writes them.*'} focused={focused} keys={keys} />;
}
