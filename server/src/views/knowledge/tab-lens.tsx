// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Lens: codebase-memory-mcp's own web view of the graph, which a terminal cannot draw. Its state here, turning it on, and
// its address to open in the browser of the computer the person sits at, through a forwarded port.
import type { ReactNode } from 'react';
import { LENS_WORKSPACES } from '@axiboard/shared/knowledge-model';
import { LENS_ABOUT, LENS_SILENT, LENS_WARNING } from '@axiboard/shared/knowledge-words';
import { useCopy } from '../../ui/clipboard';
import { useKeys, useLoaded, useShell, type Loaded } from '../../ui/hooks';
import { plainText } from '../../ui/plain-text';
import { Message } from '../../ui/state';
import type { Tone } from '../../ui/tone';
import type { Link } from '../../link/link';
import { createKept } from '../files/kept';
import type { FolderTarget } from './data';
import { turnLensOn } from './lens';
import { wrap } from './section-list';
import type { TabProps } from './tab-props';
import { useRun } from './use-actions';

async function readLens(link: Link, at: FolderTarget, workspace: string) {
  const answer = await link.computer('knowledge-lens', at.projectId, at.folder, workspace);
  if (answer.error) throw new Error(answer.error);
  return answer;
}

type Info = Awaited<ReturnType<typeof readLens>>;

/** The line that brings the port to the computer the person sits at: ssh listens there on 127.0.0.1 alone. */
const forwarded = (port: string): string => `ssh -L ${port}:127.0.0.1:${port} <user>@<this computer>`;

const useKeptWorkspace = createKept<string>();

function Said({ text, tone }: Readonly<{ text: string; tone?: Tone }>): ReactNode {
  return wrap(plainText(text), 76).map((line, i) => <Message key={i} text={line} {...(tone ? { tone } : {})} />);
}

interface ServedProps {
  readonly info: Info;
  readonly indexed: boolean;
  readonly workspace: string;
  readonly focused: boolean;
  readonly pick: (workspace: string) => void;
}

/** The Lens answers: its address, and how to reach it from elsewhere. */
function Served({ info, indexed, workspace, focused, pick }: ServedProps): ReactNode {
  const { dialogs } = useShell();
  const copy = useCopy();
  const run = useRun();
  const command = forwarded(String(info.port));
  const choose = (): void =>
    run(async () => {
      const picked = await dialogs.pick({ title: 'Workspace', choices: LENS_WORKSPACES.map((w) => ({ id: w.id, title: w.label })), initial: workspace });
      if (picked !== null) pick(picked);
    });
  useKeys(focused, [
    { key: 'w', label: 'workspace', run: choose },
    { key: 'y', label: 'copy address', run: () => copy(info.url) },
    { key: 'c', label: 'copy ssh line', run: () => copy(command) },
  ]);
  return (
    <>
      {indexed ? null : <Said text="This folder is not indexed yet: the Lens opens on its own project list." />}
      <Said text="The Lens is a 3D web page, which a terminal cannot draw. Open it in a browser:" />
      <Said text={info.url} tone="accent" />
      <Said text="From your own computer, forward its port first, then open the same address there:" />
      <Said text={command} tone="accent" />
      <Said text={LENS_WARNING} tone="warning" />
    </>
  );
}

function Off({ focused, reload }: Readonly<{ focused: boolean; reload: () => void }>): ReactNode {
  const { link, dialogs } = useShell();
  const run = useRun();
  const turnOn = (): void =>
    run(async () => {
      if (await turnLensOn(dialogs, link)) reload();
    });
  useKeys(focused, [{ key: 't', label: 'turn the Lens on', run: turnOn }]);
  return (
    <>
      <Said text="The Lens is off" tone="text" />
      <Said text={`${LENS_ABOUT} ${LENS_WARNING}`} />
    </>
  );
}

/** What stands instead of the address: the Lens is being looked for, was not reached, or does not answer. */
function missing({ data, error }: Loaded<Info>): ReactNode {
  if (error) return <Said text={`The Lens could not be reached: ${error}`} tone="danger" />;
  if (!data) return <Said text="Looking for the Lens…" />;
  return (
    <>
      <Said text={`The Lens is not answering on port ${String(data.port)}`} tone="warning" />
      <Said text={LENS_SILENT} />
    </>
  );
}

export function LensTab({ projectId, folder, focused }: TabProps): ReactNode {
  const [workspace, keep] = useKeptWorkspace(projectId, () => 'galaxy');
  const at = { projectId, folder: folder.path };
  const read = useLoaded(`knowledge-lens:${projectId}:${folder.path}:${workspace}`, (link) => readLens(link, at, workspace), ['knowledge-changed']);
  const { data } = read;
  useKeys(focused, [{ key: 'r', label: 'look again', run: read.reload }]);
  if (data && !data.enabled) return <Off focused={focused} reload={read.reload} />;
  if (!data?.reachable || read.error) return missing(read);
  return <Served info={data} indexed={folder.indexed} workspace={workspace} focused={focused} pick={(picked) => keep(() => picked)} />;
}
