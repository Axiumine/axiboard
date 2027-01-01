// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Instructions: read, edit or try first, decide on the change that waits, and go back to an earlier version.
import type { AgentRevision } from '@axiboard/shared/agent-profile';
import type { TrialOverview } from '@axiboard/shared/agent-trials';
import { useState, type ReactNode } from 'react';
import { attempt } from '../../ui/attempt';
import type { KeyBinding } from '../../ui/contract';
import { useShell } from '../../ui/hooks';
import { plainText } from '../../ui/kit';
import { useLiveSessions } from '../../ui/live-sessions';
import { ContextText, useContextText } from './context-text';
import { ask, request } from './data';
import { Detail } from './detail';
import { Editor } from './editor';
import { useInstructionsDraft } from './instructions-draft';
import { Proposal, proposedBy } from './instructions-proposal';
import { Version } from './instructions-version';
import { sessionNamer, useTrials } from './reads';
import type { TabProps } from './tab-props';

const START = 200;

type Open = { readonly kind: 'edit' } | { readonly kind: 'proposal' } | { readonly kind: 'version'; readonly version: AgentRevision } | null;

function useHistory({ agent }: TabProps, open: (next: Open) => void): () => void {
  const { link, dialogs } = useShell();
  const history = (): Promise<boolean> =>
    attempt(dialogs, async () => {
      const revisions = await ask(link, 'get-agent-revisions', agent.id);
      const picked = await dialogs.pick({
        title: 'Revisions of the instructions',
        choices: revisions.map((one) => ({ id: String(one.revision), title: `Revision ${one.revision} · ${one.by} · ${one.at.slice(0, 16).replace('T', ' ')}`, detail: plainText(one.instructions.slice(0, START)).replace(/\s+/g, ' ') })),
      });
      const version = revisions.find((one) => String(one.revision) === picked);
      if (version) open({ kind: 'version', version });
    });
  return () => void history();
}

/** Saves the text, or keeps it as a change to try first. */
function useWrite({ agent, reload }: TabProps) {
  const { link, dialogs } = useShell();
  const written = (work: () => Promise<unknown>, said: string): Promise<boolean> =>
    attempt(dialogs, async () => {
      await work();
      dialogs.notice(said);
      reload();
    });
  return {
    save: (text: string) => written(() => ask(link, 'update-agent-profile', agent.id, { instructions: text }), 'Saved. It applies to new conversations.'),
    tryFirst: (text: string) => written(() => request(link, 'propose-agent-instructions', agent.id, text), 'Kept as a change that waits: run the trials on it before you accept it.'),
  };
}

interface ReadProps extends TabProps {
  readonly trials: TrialOverview | undefined;
  /** Changes of the instructions were typed and not saved. */
  readonly unsaved: boolean;
  readonly open: (next: Open) => void;
}

function Read(props: ReadProps): ReactNode {
  const { agent, focused, trials, unsaved, open } = props;
  const store = useLiveSessions();
  const history = useHistory(props, open);
  const context = useContextText(agent.id);
  const proposal = trials?.proposal;
  if (context.shown) return <ContextText context={context} focused={focused} />;
  const waiting: KeyBinding[] = proposal ? [{ key: 'p', label: 'read the change', run: () => open({ kind: 'proposal' }) }] : [];
  const keys: KeyBinding[] = [{ key: 'e', label: 'edit', run: () => open({ kind: 'edit' }) }, { key: 'h', label: 'history', run: history }, { key: 'x', label: 'see the exact text', run: context.see }, ...waiting];
  const draft = unsaved ? 'Changes not saved are kept: e goes on with them.' : '';
  const change = proposal ? `A change of the instructions waits (${proposedBy(proposal, sessionNamer(store))}). p reads it.` : '';
  const note = [draft, change].filter(Boolean).join(' ');
  return <Detail title={`Revision ${agent.revision} · ${agent.instructions.length} characters`} text={agent.instructions || '*No instructions yet. e writes them.*'} focused={focused} keys={keys} note={note} />;
}

export function InstructionsTab(props: TabProps): ReactNode {
  const { agent, focused } = props;
  const trials = useTrials(agent.id);
  const [open, setOpen] = useState<Open>(null);
  const write = useWrite(props);
  const draft = useInstructionsDraft(agent.id);
  const close = (): void => setOpen(null);
  if (open?.kind === 'edit') return <Editor title="Instructions" initial={agent.instructions} focused={focused} save={write.save} tryFirst={write.tryFirst} close={close} draft={draft} />;
  if (open?.kind === 'version') return <Version {...props} version={open.version} close={close} />;
  if (open?.kind === 'proposal' && trials.data?.proposal) return <Proposal {...props} proposal={trials.data.proposal} run={trials.data.run} close={close} />;
  return <Read {...props} trials={trials.data} unsaved={draft.left !== null} open={setOpen} />;
}
