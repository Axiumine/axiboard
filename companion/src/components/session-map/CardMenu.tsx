// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The menu of a card: the one the app shows for that thing elsewhere, with the ways to open it first.
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import { useAgentRead } from '@/agents/api';
import { useAgentCommands } from '@/agents/roster/useAgentCommands';
import { ProjectActions } from '@/components/project/ProjectActions';
import { SessionActions } from '@/components/SessionActions';
import { Sheet, type SheetOption } from '@/components/Sheet';
import { useFileMenu } from '@/files/file-menu';
import type { Project } from '@/projects/model';
import { useMinute } from '@/projects/queries';
import type { Session } from '@/sessions/model';
import { copyText, isFile, isPage } from '@/session-map/open';
import { nodeTitle } from '@/session-map/words';
import { request, useCapability, useConnection } from '@/store/connection';
import type { MapNode } from '@axiboard/shared/session-map/types';

type Props = {
  node: MapNode | null;
  project: Project | null;
  sessions: ReadonlyMap<string, Session>;
  /** "Open here" or "Beside the map", and "Go to it". */
  ways: SheetOption[];
  onClose: () => void;
  onProjectClose: () => void;
};

function useAgentOptions(node: MapNode | null): SheetOption[] {
  const has = useCapability('get-agent-profiles');
  const rows = useAgentRead('get-agent-profiles', has && node?.kind === 'question' ? [] : null).data;
  const { rowMenu } = useAgentCommands();
  const agent = node?.kind === 'question' ? rows?.find((one) => one.id === node.question.agent.id) : undefined;
  return agent ? rowMenu(agent) : [];
}

/** What the Files tab offers of a file of the computer. */
function useFileOptions(node: MapNode | null): SheetOption[] {
  const online = useConnection((s) => s.status.state === 'online');
  const path = node?.kind === 'thing' && isFile(node) ? node.thing.place : null;
  const opened = useQuery({ queryKey: ['opened-files'], queryFn: () => request('get-opened-files'), enabled: online && !!path });
  const fileMenu = useFileMenu();
  if (!path) return [];
  const has = (list: readonly { filePath: string }[] | undefined) => !!list?.some((file) => file.filePath === path);
  return [...fileMenu({ path, pinned: has(opened.data?.pinned), opened: has(opened.data?.opened) }), { label: 'Copy path', onPress: () => copyText(path) }];
}

export function CardMenu({ node, project, sessions, ways, onClose, onProjectClose }: Props) {
  // The card last shown: the menu's own prompts ask once it has closed.
  const [last, setLast] = useState(node);
  if (node && node !== last && node.id !== last?.id) setLast(node);
  const session = last?.kind === 'session' ? (sessions.get(last.id) ?? null) : null;
  const agent = useAgentOptions(last);
  const file = useFileOptions(last);
  const page = last?.kind === 'thing' && isPage(last) ? [{ label: 'Copy address', onPress: () => copyText(last.thing.place) }] : [];
  const now = useMinute();
  return (
    <>
      <SessionActions session={node && session} onClose={onClose} extra={ways} />
      <Sheet visible={!!node && !session} title={node ? nodeTitle(node) : ''} options={[...ways, ...agent, ...file, ...page]} onClose={onClose} />
      <ProjectActions project={project} now={now} onClose={onProjectClose} />
    </>
  );
}
